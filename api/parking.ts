// Car parks around a 0.05° grid point: OpenStreetMap places from Supabase (tanken_parking_places, migration 0013, docs/parking.md) plus
// live free spaces from the open MobiData BW ParkAPI (no key, no Tankerkönig token). Either half may fail; the other is still served.
// Upstream load stays small: grid-snapped coordinates, 5 min CDN cache, one small call per miss, per-client and app-wide limits.
// Never put coordinates in an error.
import { logServerError } from './_lib/errlog.js';
import { livePlace, mergePlaces, openSources, PARKAPI, type ApiSite, type Kind, type Place, type Source } from './_lib/parking.js';
import { clientWait, globalWait } from './_lib/ratelimit.js';
import { sb } from './_lib/sb.js';

const COORD = /^\d{1,2}\.\d{2}$/;
const onGrid = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
const json = (body: unknown, status = 200, cdnS = 0, retry?: number) => {
  const r = new Response(JSON.stringify(body), { status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'CDN-Cache-Control': cdnS ? `public, s-maxage=${cdnS}, stale-while-revalidate=${cdnS * 2}` : 'no-store',
  } });
  if (retry) r.headers.set('Retry-After', String(retry));
  return r;
};

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${PARKAPI}${path}`, { headers: { 'User-Agent': 'Tanken-PWA (+https://tanken-plum.vercel.app)', Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`mobidata parking ${r.status}`);
  return r.json() as Promise<T>;
}

// Openly licensed sources, kept for a day in the warm function.
let memo: { at: number; map: Map<number, string> } | null = null;
async function sources() {
  if (memo && Date.now() - memo.at < 864e5) return memo.map;
  const { items = [] } = await get<{ items?: Source[] }>('/sources');
  memo = { at: Date.now(), map: openSources(items) };
  return memo.map;
}

type Row = { osm_id: string; lat: number; lng: number; name: string; kind: Kind; pr: boolean; cap: number | null; fee: boolean | null; height: number | null };
const stored = async (lat: number, lng: number): Promise<Place[]> =>
  ((await sb('rpc/parking_near', { method: 'POST', body: JSON.stringify({ p_lat: lat, p_lng: lng }) })) as Row[]).map((r) => ({
    id: r.osm_id, lat: r.lat, lng: r.lng, name: r.name, kind: r.kind,
    ...(r.pr ? { pr: true } : {}), ...(r.cap != null ? { cap: r.cap } : {}), ...(r.fee != null ? { fee: r.fee } : {}), ...(r.height != null ? { height: r.height } : {}),
  }));

async function live(lat: string, lng: string): Promise<{ places: Place[]; by: string[] } | null> {
  if (await globalWait('parking-all', 30, 60)) return null;
  const [open, { items = [] }] = await Promise.all([
    sources(), get<{ items?: ApiSite[] }>(`/parking-sites?purpose=CAR&lat=${lat}&lon=${lng}&radius=5000&limit=499`),
  ]);
  const now = Date.now(), places: Place[] = [], by = new Set<string>();
  for (const s of items) {
    const p = open.has(s.source_id) ? livePlace(s, now) : null;
    if (p) { places.push(p); by.add(open.get(s.source_id)!); }
  }
  return { places, by: [...by] };
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const keys = [...u.searchParams.keys()].sort().join(',');
  if (keys !== 'lat,lng') return json({ error: 'use ?lat=&lng= only' }, 400);
  const ls = u.searchParams.get('lat')!, gs = u.searchParams.get('lng')!;
  const lat = Number(ls), lng = Number(gs);
  if (!COORD.test(ls) || !COORD.test(gs) || !onGrid(lat, 0.05) || !onGrid(lng, 0.05) || lat.toFixed(2) !== ls || lng.toFixed(2) !== gs
    || lat < 47.2 || lat > 55.1 || lng < 5.8 || lng > 15.1) {
    return json({ error: 'lat/lng must be x.xx on the 0.05 grid in Germany' }, 400);
  }
  const wait = await clientWait(req, 'parking', 30, 300);
  if (wait) return json({ error: 'busy', retryAfter: wait }, 429, 0, wait);

  const [o, l] = await Promise.allSettled([stored(lat, lng), live(ls, gs)]);
  for (const r of [o, l]) if (r.status === 'rejected') await logServerError('api/parking', r.reason);
  if (o.status === 'rejected' && (l.status === 'rejected' || !l.value)) return json({ error: 'unavailable' }, 502);
  const lv = l.status === 'fulfilled' ? l.value : null;
  const places = mergePlaces(o.status === 'fulfilled' ? o.value : [], lv?.places ?? []);
  // A half answer is kept only for a minute, so the missing half comes back soon.
  return json({ places, by: lv?.by ?? [], at: new Date().toISOString() }, 200, lv && o.status === 'fulfilled' ? 300 : 60);
}
