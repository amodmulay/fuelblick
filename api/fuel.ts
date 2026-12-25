// Tankerkönig proxy. The key lives only in the Vercel env var TANKERKOENIG_API_KEY (never sent to clients).
//
// Rate rules (Tankerkönig free API: "Abfragefrequenz auf einen request/Minute beschränkt", creativecommons.tankerkoenig.de):
// 1. Global budget: every upstream call needs a token from take_upstream() (api/_lib/upstream.ts, migration 0008),
//    which grants at most ONE per minute for the whole app, shared with api/push-check.ts. Hard cap, any user count.
// 2. Shared cache: results are kept in Supabase fuel_cache. Fresh (< 5 min) rows are served without upstream; when no
//    token is free, the last stored copy is served stale (servedAt / price_at show its age). Only data never fetched
//    before gets a 429 with Retry-After (the client shows "try again at …"). First impression: an area never fetched is
//    answered from the nearest cached area (≤ 40 km, shown with its age); only when there is none, a capped reserve
//    (10 calls/hour app-wide, never past the per-IP limit) may make one upstream call beside the budget.
// 3. Big shared areas: one list.php call (rad 25 km) covers a whole 0.25° cell (~28 × 18 km); each request gets the
//    stations within 7 km of its 0.05° point, cut from that cell's copy.
// 4. Stations: detail.php only when a station is first seen (or its hours are > 30 days old). Price refreshes use
//    prices.php, batching up to 10 recently wanted stale stations into one call (detail.php is not for polling).
// 5. Vercel CDN in front (keyed on the canonical URL only), plus a per-IP limiter so one client can't take every token.
import { createHmac } from 'node:crypto';
import { logServerError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';
import { HOURS_MAX_S, num, station } from './_lib/station.js';
import { API, logCall, takeToken } from './_lib/upstream.js';

const AREA = 0.25, AREA_RAD = 25, RAD = 7, FRESH_S = 300, WANTED_S = 1800;
const NEAR_KM = 40, RESERVE_PER_H = 10; // first-load fallback: nearest cached area, then at most 10 extra calls an hour app-wide
const RATE_MAX = 5, RATE_WINDOW_S = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COORD = /^\d{1,2}\.\d{2}$/;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = { key: string; body: any; fetched_at: string; wanted_at?: string };

// CDN keeps fresh data until it would turn 5 min old; stale data only 30 s, so the next try for a token comes soon.
const json = (body: unknown, status = 200, cdnS = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'CDN-Cache-Control': status === 200 && cdnS > 0 ? `public, s-maxage=${cdnS}` : 'no-store',
    },
  });
const ageS = (r: Row) => (Date.now() - Date.parse(r.fetched_at)) / 1000;
const cdnFor = (r: Row) => Math.max(30, Math.floor(FRESH_S - ageS(r)));
const tooMany = (s: number) => {
  const r = json({ error: 'busy', retryAfter: s }, 429);
  r.headers.set('Retry-After', String(s));
  return r;
};

// Per-client limit, checked only before using a token. The IP is HMAC-hashed and rows expire within an hour.
async function ipWait(req: Request): Promise<number> {
  const c = sbConf();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip');
  if (!c || !ip) return 0;
  const key = createHmac('sha256', c.sk).update(ip).digest('base64url').slice(0, 22);
  try {
    const n = Number(await sb('rpc/rate_hit', { method: 'POST', body: JSON.stringify({ p_key: key, p_limit: RATE_MAX, p_window_s: RATE_WINDOW_S }) }));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 0; }
}
/** 0 = may call upstream now; else seconds to wait. */
async function mayCall(req: Request) {
  const w = await ipWait(req);
  return w || takeToken();
}

const onGrid = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = Math.PI / 180, x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}
const getRow = async (key: string): Promise<Row | null> =>
  ((await sb(`fuel_cache?key=eq.${key}&select=key,body,fetched_at`)) as Row[])[0] ?? null;
// The requested row gets wanted_at = now; batched rows keep theirs (PostgREST bulk upserts need the same columns).
const putRows = (rows: Row[]) =>
  sb('fuel_cache', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify(rows.map((r) => ({ key: r.key, body: r.body, fetched_at: r.fetched_at, wanted_at: r.wanted_at ?? new Date().toISOString() }))) });

/** Nearest cached area row (any age) within NEAR_KM of the point; no upstream call. For visitors whose own cell was never fetched. */
async function nearestArea(lat: number, lng: number): Promise<Row | null> {
  const keys = (await sb('fuel_cache?key=like.a_*&select=key')) as { key: string }[];
  let best: { key: string; d: number } | null = null;
  for (const { key } of keys) {
    const [, la, lo] = key.split('_');
    const d = km(lat, lng, Number(la), Number(lo));
    if (d <= NEAR_KM && (!best || d < best.d)) best = { key, d };
  }
  return best ? getRow(best.key) : null;
}
/** Small app-wide allowance (migration-free: the rate_hit counter) for a cell nobody has fetched yet and no cache nearby. */
async function reserveWait(): Promise<number> {
  try {
    const n = Number(await sb('rpc/rate_hit', { method: 'POST', body: JSON.stringify({ p_key: 'first-load', p_limit: RESERVE_PER_H, p_window_s: 3600 }) }));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 3600; }
}

async function area(req: Request, lat: number, lng: number, key: string) {
  const al = Math.round(lat / AREA) * AREA, ag = Math.round(lng / AREA) * AREA;
  const ck = `a_${al.toFixed(2)}_${ag.toFixed(2)}`;
  let row = await getRow(ck);
  if (!row || ageS(row) >= FRESH_S) {
    const ipw = await ipWait(req);
    let wait = ipw || await takeToken(), viaReserve = false;
    // First impression: no budget and nothing cached for this cell. Serve the nearest cached area (marked by its age);
    // only if there is none within NEAR_KM, take one call from the small first-load reserve (never past the per-IP limit).
    if (wait && !row) {
      row = await nearestArea(lat, lng);
      if (row) {
        const near = (row.body as any[]).some((s) => km(lat, lng, s.lat, s.lng) <= RAD);
        if (!near) row = null;
      }
      if (!row && !ipw && !(await reserveWait())) { wait = 0; viaReserve = true; }
    }
    if (!wait) {
      const at = new Date().toISOString();
      const j: any = await fetch(`${API}/list.php?lat=${al.toFixed(2)}&lng=${ag.toFixed(2)}&rad=${AREA_RAD}&sort=dist&type=all&apikey=${key}`)
        .then((r) => r.json()).catch(() => null);
      await logCall(viaReserve ? 'reserve' : 'list', !!j?.ok); // reserve calls are counted apart in /admin
      if (j?.ok) {
        row = { key: ck, body: j.stations.map((s: any) => station(s, at)), fetched_at: at };
        await putRows([row]).catch(() => {});
      }
    }
    if (!row) return wait ? tooMany(wait) : await upstreamFailed();
  }
  const stations = (row.body as any[])
    .map((s) => ({ ...s, dist: Math.round(km(lat, lng, s.lat, s.lng) * 10) / 10 }))
    .filter((s) => s.dist <= RAD)
    .sort((a, b) => a.dist - b.dist);
  return json({ stations, servedAt: row.fetched_at }, 200, cdnFor(row));
}

async function one(req: Request, id: string, key: string) {
  const sk = `s_${id}`;
  let row = await getRow(sk);
  if (row && ageS(row) < FRESH_S) {
    await sb(`fuel_cache?key=eq.${sk}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify({ wanted_at: new Date().toISOString() }) }).catch(() => {});
    return json({ station: row.body }, 200, cdnFor(row));
  }
  const wait = await mayCall(req);
  if (!wait) {
    const at = new Date().toISOString();
    const metaAge = row?.body?.meta_at ? (Date.now() - Date.parse(row.body.meta_at)) / 1000 : Infinity;
    if (metaAge >= HOURS_MAX_S) {
      // New station (or week-old hours): one detail.php call.
      const j: any = await fetch(`${API}/detail.php?id=${id}&apikey=${key}`).then((r) => r.json()).catch(() => null);
      await logCall('detail', !!j?.ok);
      if (j?.ok) {
        row = { key: sk, body: { ...station(j.station, at), meta_at: at }, fetched_at: at };
        await putRows([row]).catch(() => {});
      }
    } else {
      // Known station: prices.php for it plus up to 9 other stale stations clients asked for in the last 30 min.
      const since = new Date(Date.now() - WANTED_S * 1000).toISOString(), stale = new Date(Date.now() - FRESH_S * 1000).toISOString();
      const others: Row[] = await sb(`fuel_cache?key=like.s_*&key=neq.${sk}&wanted_at=gte.${since}&fetched_at=lt.${stale}`
        + '&select=key,body,fetched_at,wanted_at&order=wanted_at.desc&limit=9').catch(() => []);
      const batch: Row[] = [{ ...row!, wanted_at: undefined }, ...others];
      const j: any = await fetch(`${API}/prices.php?ids=${batch.map((r) => r.key.slice(2)).join(',')}&apikey=${key}`)
        .then((r) => r.json()).catch(() => null);
      await logCall('prices', !!j?.ok);
      if (j?.ok) {
        const upd = batch.map((r) => {
          const p = j.prices?.[r.key.slice(2)];
          return p ? { key: r.key, wanted_at: r.wanted_at, fetched_at: at, body: { ...r.body, e5: num(p.e5), e10: num(p.e10), diesel: num(p.diesel),
            is_open: p.status === 'open', price_at: at } } : r;
        });
        row = upd[0];
        await putRows(upd).catch(() => {});
      }
    }
  }
  if (!row) return wait ? tooMany(wait) : await upstreamFailed();
  return json({ station: row.body }, 200, cdnFor(row));
}

/** Tankerkönig returned nothing and no cached copy exists: record it (shown in /admin) and answer 502. */
async function upstreamFailed() {
  await logServerError('api/fuel upstream', new Error('Tankerkönig returned no data and no cached copy exists'));
  return json({ error: 'upstream' }, 502);
}

export async function GET(req: Request) {
  const key = process.env.TANKERKOENIG_API_KEY;
  if (!key || !sbConf()) {
    await logServerError('api/fuel', new Error(`not configured: ${!key ? 'TANKERKOENIG_API_KEY' : 'Supabase'} missing`));
    return json({ error: 'not configured' }, 500);
  }
  const u = new URL(req.url);

  // Cache-busting guard: only `?id=<lowercase uuid>` or `?lat=<x.xx>&lng=<x.xx>` (0.05° grid, Germany); else 400.
  const keys = [...u.searchParams.keys()].sort().join(',');
  if (keys !== 'id' && keys !== 'lat,lng') return json({ error: 'use ?id= or ?lat=&lng= only' }, 400);

  try {
    const id = u.searchParams.get('id');
    if (id !== null) {
      if (!UUID.test(id)) return json({ error: 'bad id' }, 400);
      return await one(req, id, key);
    }
    const ls = u.searchParams.get('lat')!, gs = u.searchParams.get('lng')!;
    const lat = Number(ls), lng = Number(gs);
    if (!COORD.test(ls) || !COORD.test(gs) || !onGrid(lat, 0.05) || !onGrid(lng, 0.05) || lat.toFixed(2) !== ls || lng.toFixed(2) !== gs
      || lat < 47.2 || lat > 55.1 || lng < 5.8 || lng > 15.1) {
      return json({ error: 'lat/lng must be x.xx on the 0.05 grid in Germany' }, 400);
    }
    return await area(req, lat, lng, key);
  } catch (e) {
    // Supabase unreachable or not set up (e.g. migration 0008 missing): fail closed, no upstream call without the
    // global budget. 503, not 429, and logged, so an outage is visible instead of looking like a busy minute.
    await logServerError('api/fuel', e); // Vercel log + error table (best effort: the table may be what is unreachable)
    const r = json({ error: 'unavailable', retryAfter: 60 }, 503);
    r.headers.set('Retry-After', '60');
    return r;
  }
}
