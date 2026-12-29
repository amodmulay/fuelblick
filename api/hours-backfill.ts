// Opening-hours backfill, called every 5 minutes by Supabase pg_cron (migration 0011) with `Authorization: Bearer $CRON_SECRET`.
// Hours only come from detail.php (one station per call), so a station nobody has opened yet has none. This job fills them in
// slowly, ahead of time, for stations in the areas people actually use (the cached area lists, newest first), and re-reads
// each station's hours once a month (HOURS_MAX_S). Fuel stations only.
//
// Tankerkönig rules: at most ONE detail.php call per run, and only with a token from the global one-call-per-minute budget
// (api/_lib/upstream.ts). It never competes with users: it does nothing when any real upstream call happened in the last
// IDLE_S seconds, so a busy app keeps its tokens for prices and the job just waits for a quiet moment.
import { logServerError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';
import { hoursStale, station } from './_lib/station.js';
import { API, logCall, takeToken } from './_lib/upstream.js';

const IDLE_S = 150, AREAS = 4, CHUNK = 120, MAX_IDS = 720;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** First station id (in list order) whose stored hours are missing or a month old; `have` maps id -> meta_at. */
export function nextStale(ids: string[], have: Map<string, string | null>, now: number): string | null {
  return ids.find((id) => hoursStale(have.get(id), now)) ?? null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function run(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET, key = process.env.TANKERKOENIG_API_KEY;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'forbidden' }, 403);
  if (!key || !sbConf()) {
    await logServerError('api/hours-backfill', new Error(`not configured: ${!key ? 'TANKERKOENIG_API_KEY' : 'Supabase'} missing`));
    return json({ error: 'not configured' }, 503);
  }
  const now = Date.now();

  // Quiet moments only: a recent real call means users (or push-check) are using the budget.
  const recent = (await sb(`tanken_upstream_calls?ts=gte.${new Date(now - IDLE_S * 1000).toISOString()}&select=id&limit=1`)) as unknown[];
  if (recent.length) return json({ skipped: 'busy' });

  // Stations of the most recently refreshed area lists, in list order (nearest the cell centre first).
  const areas = (await sb(`tanken_fuel_cache?key=like.a_*&select=body&order=fetched_at.desc&limit=${AREAS}`)) as { body: any[] }[];
  const ids = [...new Set(areas.flatMap((a) => (Array.isArray(a.body) ? a.body.map((s) => String(s.id)) : [])))].slice(0, MAX_IDS);

  let target: string | null = null;
  for (let i = 0; i < ids.length && !target; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const rows = (await sb(`tanken_fuel_cache?key=in.(${part.map((id) => `s_${id}`).join(',')})&select=key,meta_at:body->>meta_at`)) as { key: string; meta_at: string | null }[];
    target = nextStale(part, new Map(rows.map((r) => [r.key.slice(2), r.meta_at])), now);
  }
  if (!target) return json({ done: true, checked: ids.length });

  if (await takeToken()) return json({ skipped: 'no token' });
  const at = new Date().toISOString();
  const j: any = await fetch(`${API}/detail.php?id=${target}&apikey=${key}`).then((r) => r.json()).catch(() => null);
  await logCall('detail', !!j?.ok);
  if (!j?.ok) return json({ ok: false });
  // wanted_at stays at the epoch so this row doesn't join the prices.php batches meant for stations users asked for.
  await sb('tanken_fuel_cache', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify([{ key: `s_${target}`, body: { ...station(j.station, at), meta_at: at }, fetched_at: at, wanted_at: '1970-01-01T00:00:00Z' }]) });
  return json({ ok: true });
}

// Any exception (Supabase 5xx, bad data, a bug) is recorded for /admin instead of only becoming a bare 500.
export async function GET(req: Request) {
  try { return await run(req); }
  catch (e) {
    await logServerError('api/hours-backfill', e);
    return json({ error: 'failed' }, 500);
  }
}
