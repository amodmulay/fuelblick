// Price-drop checker, called every minute by Supabase pg_cron (migration 0007) with `Authorization: Bearer $CRON_SECRET`.
//
// Tankerkönig rules: at most ONE push-check call per CHECK_EVERY (default 10 min), to prices.php, and only with a token
// from the global one-call-per-minute budget shared with api/fuel.ts (the
// endpoint meant for repeated price checks; max 10 ids). Runs in between make no upstream call. Each check takes the 10
// subscribed stations checked longest ago, so with many stations each is checked less often instead of calling more.
//
// Per subscription: a push is sent when the price falls below its baseline, the last push was ≥ MIN_GAP ago and the
// user's daily limit (per_day, chosen in Settings; days in Europe/Berlin) is not used up.
// The baseline follows the price up (so "drop" means below the recent level) and resets to the price after each push.
// Test subscriptions (see api/push.ts) get a push on every run (every minute) with the last stored price: no upstream call.
// web-push is CommonJS; under Node ESM (Vercel nodejs26.x) the default import is undefined, so unwrap .default when present.
import * as webpushModule from 'web-push';
const webpush: typeof import('web-push') = (webpushModule as any).default ?? webpushModule;
import { logServerError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';
import { API, logCall, takeToken } from './_lib/upstream.js';
// Minimum minutes between two price-drop pushes to one user (on top of their daily limit). Env PUSH_MIN_GAP_MIN, default 150.
const MIN_GAP_MS = (Number(process.env.PUSH_MIN_GAP_MIN) || 150) * 60_000;
// Minutes between real Tankerkönig checks (one prices.php call each). Env PUSH_CHECK_EVERY_MIN, default 10.
const CHECK_EVERY_MS = Math.max(5, Number(process.env.PUSH_CHECK_EVERY_MIN) || 10) * 60_000;
const LABEL: Record<string, string> = { e5: 'Super E5', e10: 'Super E10', diesel: 'Diesel' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const eur = (v: number) => v.toFixed(3).replace('.', ',') + ' €';

type Sub = { endpoint: string; p256dh: string; auth: string; station_id: string; station_name: string; fuel: string;
  test: boolean; baseline: number | null; notified_at: string | null; per_day: number; day: string | null; day_count: number;
  price: number | null; checked_at: string | null };

/* eslint-disable @typescript-eslint/no-explicit-any */
// Any exception inside a run (Supabase 5xx, bad data, a bug) is recorded for /admin instead of only becoming a bare 500.
// A crash while the module loads (like the web-push import problem) can't be caught here; it shows up in the Vercel runtime logs.
export async function GET(req: Request) {
  try { return await run(req); }
  catch (e) {
    await logServerError('api/push-check', e);
    return json({ error: 'failed' }, 500);
  }
}

async function run(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET, key = process.env.TANKERKOENIG_API_KEY;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'forbidden' }, 403);
  if (!key || !pub || !priv || !sbConf()) {
    const missing = [!key && 'TANKERKOENIG_API_KEY', !pub && 'VAPID_PUBLIC_KEY', !priv && 'VAPID_PRIVATE_KEY', !sbConf() && 'Supabase'].filter(Boolean);
    await logServerError('api/push-check', new Error(`not configured: ${missing.join(', ')} missing`));
    return json({ error: 'not configured' }, 503);
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://tanken-plum.vercel.app/impressum', pub, priv);

  const now = Date.now(), nowIso = new Date(now).toISOString();
  const today = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  let sent = 0, failed = 0, stations = 0;
  const push = async (s: Sub, body: string) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: s.station_name || 'Tanken', body }), { TTL: 3600, urgency: 'normal', timeout: 8000 });
      sent++;
      return true;
    } catch (e: any) {
      failed++;
      // Subscription gone (user revoked permission / uninstalled): drop it. Normal churn, not an error.
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await sb(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
        return false;
      }
      // Anything else is a real problem, shown in /admin (status only, never the endpoint): 401/403 = VAPID key mismatch,
      // 413 = payload too big, no status = timeout or network.
      await logServerError('api/push-check', new Error(`push send failed: ${e?.statusCode ?? e?.code ?? e?.message ?? 'unknown'}`));
      return false;
    }
  };

  // 1. Real check: at most one prices.php call per CHECK_EVERY_MS for the whole app (cron runs every minute,
  //    but upstream is skipped while the most recent check is younger than that).
  const last: { checked_at: string | null }[] = await sb('push_subs?select=checked_at&order=checked_at.desc.nullslast&limit=1');
  // A brand-new subscription (never checked, so no stored price yet) makes the next minute's check due instead of waiting
  // up to CHECK_EVERY; the global one-call-per-minute token still caps upstream.
  const fresh: unknown[] = await sb('push_subs?checked_at=is.null&select=endpoint&limit=1');
  const due = fresh.length > 0 || !last[0]?.checked_at || now - Date.parse(last[0].checked_at) >= CHECK_EVERY_MS;
  const order: { station_id: string }[] = due ? await sb('push_subs?select=station_id&order=checked_at.asc.nullsfirst&limit=500') : [];
  const ids = [...new Set(order.map((r) => r.station_id))].slice(0, 10);
  // Shares the app-wide budget of one Tankerkönig call per minute (api/_lib/upstream.ts); if the token is taken,
  // this check simply runs on a later minute.
  if (ids.length && (await takeToken()) === 0) {
    const j: any = await fetch(`${API}/prices.php?ids=${ids.join(',')}&apikey=${key}`).then((r) => r.json()).catch(() => null);
    await logCall('prices', !!j?.ok);
    if (!j?.ok) {
      await logServerError('api/push-check', new Error('Tankerkönig prices.php returned no data'));
      return json({ error: 'upstream' }, 502);
    }
    stations = ids.length;
    const subs: Sub[] = await sb(`push_subs?station_id=in.(${ids.join(',')})&select=*`);
    await Promise.all(subs.map(async (s) => {
      const p = j.prices?.[s.station_id];
      const price = p?.status === 'open' && typeof p[s.fuel] === 'number' ? (p[s.fuel] as number) : null;
      const patch: Record<string, unknown> = { checked_at: nowIso };
      if (price !== null) {
        patch.price = price;
        const base = s.baseline === null ? null : Number(s.baseline);
        const used = s.day === today ? s.day_count : 0;
        const allowed = used < s.per_day && (!s.notified_at || now - Date.parse(s.notified_at) >= MIN_GAP_MS);
        if (!s.test && base !== null && price < base && allowed) {
          const diff = Math.round((price - base) * 100);
          if (await push(s, `${LABEL[s.fuel]}: ${eur(price)} (−${Math.abs(diff) || '<1'} ct)`)) {
            Object.assign(patch, { notified_at: nowIso, baseline: price, day: today, day_count: used + 1 });
          }
        } else if (base === null || price > base) patch.baseline = price;
      }
      await sb(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'PATCH', prefer: 'return=minimal', body: JSON.stringify(patch) }).catch(() => {});
    }));
  }

  // 2. Test mode (remove later): every run (every minute), push the last stored price to test subscriptions.
  //    Uses only the price saved by step 1, never an extra upstream call.
  const tests: Sub[] = await sb('push_subs?test=is.true&price=not.is.null&select=*');
  await Promise.all(tests.map((s) => push(s, `${LABEL[s.fuel]}: ${eur(Number(s.price))} · test, checked ${
    s.checked_at ? new Date(s.checked_at).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }) : '–'}`)));

  return json({ ok: true, stations, tests: tests.length, sent, failed });
}
