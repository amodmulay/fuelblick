// EV charging prices around a 0.05° grid point, from the open MobiData BW OCPDB (api/_lib/ev.ts). No key, no Tankerkönig token.
// Upstream load stays small by design: coordinates must be on the 0.05° grid, the answer is CDN-cached for 15 minutes,
// tariffs are kept per source for an hour in the warm function, and the calls are small ones (limit < 500: MobiData BW
// rate-limits "bulk" requests, limit >= 500 or any offset, to about one a minute). Never put coordinates in an error.
import { logServerError } from './_lib/errlog.js';
import { costOf, OCPDB, SOURCES, toSite, type Cost, type Loc, type Site, type Tariff } from './_lib/ev.js';

const COORD = /^\d{1,2}\.\d{2}$/;
const onGrid = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
const json = (body: unknown, cdn = false, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'CDN-Cache-Control': cdn ? 'public, s-maxage=900, stale-while-revalidate=3600' : 'no-store',
  },
});

const UA = 'Tanken-PWA (+https://tanken-plum.vercel.app)';
async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${OCPDB}${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`mobidata ${r.status}`);
  return r.json() as Promise<T>;
}

// Tariffs per source, original_id -> cost. Eco-Movement has more than 499 tariffs, so it is read in three orders to cover most.
const memo = new Map<string, { at: number; map: Map<string, Cost> }>();
const TTL = 3_600_000;
async function tariffsOf(source: string): Promise<Map<string, Cost>> {
  const hit = memo.get(source);
  if (hit && Date.now() - hit.at < TTL) return hit.map;
  const sorts = source === 'datex2_ecomovement' ? ['id', 'created', 'last_updated'] : ['id'];
  const pages = await Promise.all(sorts.map((s) => get<{ items?: Tariff[] }>(`/ocpi/3.0/tariffs?source_uids=${source}&limit=499&sorted_by=${s}`)));
  const map = new Map<string, Cost>();
  for (const p of pages) for (const t of p.items ?? []) {
    const c = costOf(t);
    if (c && t.original_id) map.set(t.original_id, c);
  }
  memo.set(source, { at: Date.now(), map });
  return map;
}

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const keys = [...u.searchParams.keys()].sort().join(',');
    if (keys !== 'lat,lng') return json({ error: 'use ?lat=&lng= only' }, false, 400);
    const ls = u.searchParams.get('lat')!, gs = u.searchParams.get('lng')!;
    const lat = Number(ls), lng = Number(gs);
    if (!COORD.test(ls) || !COORD.test(gs) || !onGrid(lat, 0.05) || !onGrid(lng, 0.05) || lat.toFixed(2) !== ls || lng.toFixed(2) !== gs
      || lat < 47.2 || lat > 55.1 || lng < 5.8 || lng > 15.1) {
      return json({ error: 'lat/lng must be x.xx on the 0.05 grid in Germany' }, false, 400);
    }

    // Locations and every source's tariffs in parallel (tariffs are memoised for an hour), so a cold call costs one round trip.
    const [{ items: locs = [] }, ...maps] = await Promise.all([
      get<{ items?: Loc[] }>(`/v1/locations?source_uids=${SOURCES.join(',')}&lat=${ls}&lon=${gs}&radius=4000&limit=499`),
      ...SOURCES.map(tariffsOf),
    ]);
    const all = new Map<string, Cost>();
    for (const m of maps) for (const [k, v] of m) all.set(k, v);

    // The same site can be listed by two operators/sources: keep the cheaper entry per spot (about 10 m).
    const bySpot = new Map<string, Site>();
    for (const s of locs.map((l) => toSite(l, all))) {
      if (!s) continue;
      const k = `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`, o = bySpot.get(k);
      if (!o || (s.cost?.kwh ?? Infinity) < (o.cost?.kwh ?? Infinity)) bySpot.set(k, s);
    }
    const sites = [...bySpot.values()];
    return json({ sites, at: new Date().toISOString() }, true);
  } catch (e) {
    // MobiData BW down, limited or changed: never CDN-cache the failure; the app shows "unavailable".
    await logServerError('api/ev', e);
    return json({ error: 'unavailable' }, false, 502);
  }
}
