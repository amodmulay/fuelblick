// OSM amenities around a 0.05° grid point (shops, car washes, … next to fuel stations). Overpass is NOT Tankerkönig:
// no takeToken(). Results are cached 7 days in Supabase fuel_cache (key o_<lat>_<lng>), so one Overpass call per cell.
// Never throws: any failure gives 200 {anchors:[]}, logged without coordinates, and is not CDN-cached.
import { logServerError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';
import { toAnchors, type Anchor, type OsmEl } from './_lib/amenities.js';

const COORD = /^\d{1,2}\.\d{2}$/;
const TTL_S = 7 * 86400, OVERPASS = ['https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const UA = 'fuelblick/1 (+https://tanken-plum.vercel.app)';

/* eslint-disable @typescript-eslint/no-explicit-any */
const onGrid = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
const json = (body: unknown, cdn = false, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'CDN-Cache-Control': cdn ? 'public, s-maxage=86400, stale-while-revalidate=604800' : 'no-store',
  },
});
const GOOD = (anchors: Anchor[], at: string) => json({ anchors, at }, true);

/** Overpass: fuel stations within 4 km (nodes and ways only, to keep it light), plus shops/amenities within 60 m of them. */
const overpassQuery =(lat: string, lng: string) =>
  `[out:json][timeout:25];(nw["amenity"="fuel"](around:4000,${lat},${lng});)->.f;`
  + '(.f;nw["shop"](around.f:60);nw["amenity"~"^(car_wash|cafe|toilets|charging_station|restaurant|fast_food)$"](around.f:60););out center tags;';

async function fetchOverpass(lat: string, lng: string): Promise<Anchor[] | null> {
  // Try each public Overpass server in turn; log only host + status/cause (never coordinates).
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: overpassQuery(lat, lng) }),
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j: any = await r.json();
      return toAnchors(Array.isArray(j?.elements) ? (j.elements as OsmEl[]) : []);
    } catch (e: any) {
      await logServerError('api/amenities', new Error(`overpass ${new URL(url).hostname}: ${e?.cause?.code ?? e?.cause?.message ?? e?.message ?? 'unknown'}`));
    }
  }
  return null;
}

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    // Only ?lat=&lng= (cache-busting guard, like api/fuel.ts).
    const keys = [...u.searchParams.keys()].sort().join(',');
    if (keys !== 'lat,lng') return json({ error: 'use ?lat=&lng= only' }, false, 400);
    const ls = u.searchParams.get('lat')!, gs = u.searchParams.get('lng')!;
    const lat = Number(ls), lng = Number(gs);
    if (!COORD.test(ls) || !COORD.test(gs) || !onGrid(lat, 0.05) || !onGrid(lng, 0.05) || lat.toFixed(2) !== ls || lng.toFixed(2) !== gs
      || lat < 47.2 || lat > 55.1 || lng < 5.8 || lng > 15.1) {
      return json({ error: 'lat/lng must be x.xx on the 0.05 grid in Germany' }, false, 400);
    }
    // No Supabase: no cache and no budget tracking, so never call Overpass.
    if (!sbConf()) {
      await logServerError('api/amenities', new Error('not configured: Supabase missing'));
      return json({ anchors: [] });
    }

    const key = `o_${ls}_${gs}`;
    const rows: { body: { anchors: Anchor[] }; fetched_at: string }[] =
      await sb(`fuel_cache?key=eq.${key}&select=body,fetched_at`);
    const row = rows[0];
    if (row && Date.now() - Date.parse(row.fetched_at) < TTL_S * 1000) return GOOD(row.body.anchors, row.fetched_at);

    const anchors = await fetchOverpass(ls, gs);
    if (anchors) {
      const at = new Date().toISOString();
      await sb('fuel_cache', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
        body: JSON.stringify([{ key, body: { anchors }, fetched_at: at, wanted_at: at }]) }).catch(() => {});
      return GOOD(anchors, at);
    }
    // Overpass failed: a stale copy beats nothing (not CDN-cached, so the next request tries again).
    if (row) return json({ anchors: row.body.anchors, at: row.fetched_at });
    return json({ anchors: [] });
  } catch (e) {
    // Supabase down or misconfigured: never call Overpass without the cache, never 5xx.
    await logServerError('api/amenities', e);
    return json({ anchors: [] });
  }
}
