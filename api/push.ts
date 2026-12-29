// Price-drop push subscriptions. No Tankerkönig calls here: prices are checked by api/push-check.ts (cron).
// GET            → { key } VAPID public key (env VAPID_PUBLIC_KEY) for PushManager.subscribe.
// POST subscribe → upsert { sub, stationId, fuel, name, perDay } into tanken_push_subs (migration 0007).
// POST unsubscribe → delete by endpoint.
// The legacy `test` column (every-minute test mode, removed) is written as false, so old rows reset when their device next opens the app.
import { createHmac } from 'node:crypto';
import { logServerError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FUELS = new Set(['e5', 'e10', 'diesel']);
const B64U = /^[A-Za-z0-9_-]{8,200}$/;
const PER_DAY = [1, 3, 5, 10];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Only real browser push services: the checker POSTs to the stored endpoint, so an arbitrary URL would make this
// function call any host. Chrome/Edge/Android → FCM, Firefox → Mozilla, Edge/Windows → WNS, Safari/iOS → Apple.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/,
];
function endpointOk(ep: unknown): ep is string {
  if (typeof ep !== 'string' || ep.length > 1000) return false;
  try {
    const u = new URL(ep);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch { return false; }
}

// Same per-IP limiter as /api/fuel (migration 0006), separate key space: 10 writes per 5 min. Fails open.
async function limited(req: Request) {
  const c = sbConf();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip');
  if (!c || !ip) return false;
  const key = 'push:' + createHmac('sha256', c.sk).update(ip).digest('base64url').slice(0, 22);
  try { return Number(await sb('rpc/rate_hit', { method: 'POST', body: JSON.stringify({ p_key: key, p_limit: 10, p_window_s: 300 }) })) > 0; }
  catch { return false; }
}

export async function GET() {
  const key = process.env.VAPID_PUBLIC_KEY;
  return key ? json({ key }) : json({ error: 'not configured' }, 503);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function POST(req: Request) {
  if (!sbConf() || !process.env.VAPID_PUBLIC_KEY) return json({ error: 'not configured' }, 503);
  const b: any = await req.json().catch(() => null);
  const ep = b?.sub?.endpoint;
  if (!endpointOk(ep)) return json({ error: 'bad subscription' }, 400);
  if (await limited(req)) return json({ error: 'rate limited' }, 429);
  try {
    if (b.action === 'unsubscribe') {
      await sb(`tanken_push_subs?endpoint=eq.${encodeURIComponent(ep)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return json({ ok: true });
    }
    const { p256dh, auth } = b.sub.keys ?? {};
    if (b.action !== 'subscribe' || !B64U.test(p256dh ?? '') || !B64U.test(auth ?? '')
      || !UUID.test(b.stationId ?? '') || !FUELS.has(b.fuel)) return json({ error: 'bad request' }, 400);
    const name = typeof b.name === 'string' ? b.name.slice(0, 80) : '';
    const perDay = PER_DAY.includes(b.perDay) ? b.perDay : 3;
    // Upsert keeps baseline/notified_at of an existing row unless station or fuel changed (then the baseline restarts).
    const old: any[] = await sb(`tanken_push_subs?endpoint=eq.${encodeURIComponent(ep)}&select=station_id,fuel`);
    const same = old[0] && old[0].station_id === b.stationId && old[0].fuel === b.fuel;
    await sb('tanken_push_subs?on_conflict=endpoint', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: JSON.stringify({
        endpoint: ep, p256dh, auth, station_id: b.stationId, station_name: name, fuel: b.fuel, per_day: perDay, test: false,
        seen_at: new Date().toISOString(), ...(same ? {} : { baseline: null, checked_at: null }),
      }),
    });
    return json({ ok: true });
  } catch (e) { await logServerError('api/push', e); return json({ error: 'store failed' }, 502); }
}
