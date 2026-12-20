// Tankerkönig proxy. The key lives only in the Vercel env var TANKERKOENIG_API_KEY (never sent to clients).
// Rate rules are respected by Vercel's CDN cache: each response is cached for 5 minutes (s-maxage=300),
// and the client may only ask for grid-snapped areas (0.05°, ~5 km cells) or single station ids, so every
// user in a cell shares one cached response and upstream sees at most one call per cell/station per 5 minutes.
//
// Cache-busting guard: the CDN keys on the full URL, so only the exact canonical forms are served:
// `?id=<lowercase uuid>` or `?lat=<x.xx>&lng=<x.xx>` (2-decimal, on the 0.05° grid, inside Germany), nothing else.
// Anything else is a 400 without an upstream call.
//
// Per-client limit: Tankerkönig's docs cap the free API at one request per minute ("Abfragefrequenz auf einen
// request/Minute beschränkt", creativecommons.tankerkoenig.de). Each client IP may trigger at most RATE_MAX upstream
// calls per RATE_WINDOW_S (5 per 5 min = 1/min on average, allowing the 2-call app open). Only cache misses reach this
// function, so CDN hits are never counted. Counter lives in Supabase (migration 0006, rate_hit()); fails open.
import { createHmac } from 'node:crypto';

const API = 'https://creativecommons.tankerkoenig.de/json';
const CELL = 0.05, RAD = 7;
const RATE_MAX = 5, RATE_WINDOW_S = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COORD = /^\d{1,2}\.\d{2}$/;

const json = (body: unknown, status = 200, cache = true) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      // CDN-only caching; browsers handle their own 60 s cache in the app.
      'CDN-Cache-Control': cache && status === 200 ? 'public, s-maxage=300, stale-while-revalidate=60' : 'no-store',
    },
  });
// Counts each real upstream call in Supabase (for the /admin dashboard). Best effort: never blocks or fails a response.
async function logCall(kind: 'list' | 'detail', ok: boolean) {
  const url = process.env.SUPABASE_URL, sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !sk) return;
  await fetch(`${url}/rest/v1/upstream_calls`, {
    method: 'POST',
    headers: { apikey: sk, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ kind, ok }),
    signal: AbortSignal.timeout(1500),
  }).catch(() => {});
}
// Returns seconds to wait (0 = allowed). The IP is HMAC-hashed before it leaves the function and rows expire within an hour.
async function rateWait(req: Request): Promise<number> {
  const url = process.env.SUPABASE_URL, sk = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || req.headers.get('x-real-ip');
  if (!url || !sk || !ip) return 0;
  const key = createHmac('sha256', sk).update(ip).digest('base64url').slice(0, 22);
  try {
    const r = await fetch(`${url}/rest/v1/rpc/rate_hit`, {
      method: 'POST',
      headers: { apikey: sk, Authorization: `Bearer ${sk}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: key, p_limit: RATE_MAX, p_window_s: RATE_WINDOW_S }),
      signal: AbortSignal.timeout(800),
    });
    if (!r.ok) return 0;
    const n = Number(await r.json());
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch { return 0; }
}
const tooMany = (s: number) => {
  const r = json({ error: 'rate limited', retryAfter: s }, 429, false);
  r.headers.set('Retry-After', String(s));
  return r;
};
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const onGrid = (v: number) => Math.abs(v / CELL - Math.round(v / CELL)) < 1e-6;

/* eslint-disable @typescript-eslint/no-explicit-any */
const station = (s: any, now: string) => ({
  id: s.id, name: s.name, brand: s.brand, street: s.street, house_number: s.houseNumber ?? '',
  post_code: String(s.postCode ?? ''), place: s.place, lat: s.lat, lng: s.lng,
  e5: num(s.e5), e10: num(s.e10), diesel: num(s.diesel), is_open: !!s.isOpen, price_at: now, dist: s.dist ?? 0,
  // Opening hours only come from detail.php (single station), never from the area list.
  ...(Array.isArray(s.openingTimes) ? {
    hours: {
      wholeDay: !!s.wholeDay,
      times: s.openingTimes.map((t: any) => ({ text: String(t.text ?? ''), start: String(t.start ?? ''), end: String(t.end ?? '') })),
      overrides: Array.isArray(s.overrides) ? s.overrides.map(String) : [],
    },
  } : {}),
});

export async function GET(req: Request) {
  const key = process.env.TANKERKOENIG_API_KEY;
  if (!key) return json({ error: 'not configured' }, 500, false);
  const u = new URL(req.url);
  const now = new Date().toISOString();

  const keys = [...u.searchParams.keys()].sort().join(',');
  if (keys !== 'id' && keys !== 'lat,lng') return json({ error: 'use ?id= or ?lat=&lng= only' }, 400, false);

  const id = u.searchParams.get('id');
  if (id !== null) {
    if (!UUID.test(id)) return json({ error: 'bad id' }, 400, false);
    const wait = await rateWait(req);
    if (wait) return tooMany(wait);
    const j: any = await fetch(`${API}/detail.php?id=${id}&apikey=${key}`).then((r) => r.json()).catch(() => null);
    await logCall('detail', !!j?.ok);
    if (!j?.ok) return json({ error: 'upstream' }, 502, false);
    return json({ station: station(j.station, now) });
  }

  const ls = u.searchParams.get('lat')!, gs = u.searchParams.get('lng')!;
  const lat = Number(ls), lng = Number(gs);
  // Canonical = exactly what the client sends: snapped value .toFixed(2). Germany only (47.2–55.1 N, 5.8–15.1 E).
  if (!COORD.test(ls) || !COORD.test(gs) || !onGrid(lat) || !onGrid(lng) || lat.toFixed(2) !== ls || lng.toFixed(2) !== gs
    || lat < 47.2 || lat > 55.1 || lng < 5.8 || lng > 15.1) {
    return json({ error: 'lat/lng must be x.xx on the 0.05 grid in Germany' }, 400, false);
  }
  const wait = await rateWait(req);
  if (wait) return tooMany(wait);
  const j: any = await fetch(`${API}/list.php?lat=${ls}&lng=${gs}&rad=${RAD}&sort=dist&type=all&apikey=${key}`)
    .then((r) => r.json()).catch(() => null);
  await logCall('list', !!j?.ok);
  if (!j?.ok) return json({ error: 'upstream' }, 502, false);
  return json({ stations: j.stations.map((s: any) => station(s, now)), servedAt: now });
}
