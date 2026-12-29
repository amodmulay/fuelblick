// OSM amenities around a 0.05° grid point (shops, car washes, … next to fuel stations). The rows come from Supabase
// tanken_station_amenities, filled by a monthly import of a Geofabrik extract (scripts/import-amenities.mjs, docs/amenities.md).
// No upstream calls and no takeToken(). Never throws: any failure gives 200 {anchors:[]}, logged without coordinates, and is not CDN-cached.
import { logServerError } from './_lib/errlog.js';
import { sb, sbConf } from './_lib/sb.js';
import { neighbourCells, pickNearest, type Anchor, type AmenityKey } from './_lib/amenities.js';

const COORD = /^\d{1,2}\.\d{2}$/;
const KNOWN: AmenityKey[] = ['shop', 'carwash', 'cafe', 'toilets', 'ev', 'food'];
const isAmenity = (k: string): k is AmenityKey => (KNOWN as string[]).includes(k);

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

type Row = { lat: number; lng: number; brand: string; items: string[]; shop: string | null };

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
    if (!sbConf()) {
      await logServerError('api/amenities', new Error('not configured: Supabase missing'));
      return json({ anchors: [] });
    }

    // Stations in the 0.05° cells around the point (about 10 km), nearest first. Cells are indexed in the table.
    const b = neighbourCells(lat, lng);
    const [rows, meta] = await Promise.all([
      sb(`tanken_station_amenities?cell_lat=gte.${b.latMin}&cell_lat=lte.${b.latMax}&cell_lng=gte.${b.lngMin}&cell_lng=lte.${b.lngMax}&select=lat,lng,brand,items,shop&limit=1000`) as Promise<Row[]>,
      sb('tanken_amenities_meta?id=eq.1&select=imported_at') as Promise<{ imported_at: string }[]>,
    ]);
    // No import yet: nothing to show, and nothing to cache.
    const m = meta[0];
    if (!m) return json({ anchors: [] });

    const anchors = pickNearest(
      rows
        .map((r): Anchor => ({ lat: r.lat, lng: r.lng, brand: r.brand, items: r.items.filter(isAmenity), ...(r.shop ? { shop: r.shop } : {}) }))
        .filter((a) => a.items.length > 0),
      lat, lng, 300,
    );
    return GOOD(anchors, m.imported_at);
  } catch (e) {
    // Supabase down or misconfigured: never 5xx, and never CDN-cache the failure.
    await logServerError('api/amenities', e);
    return json({ anchors: [] });
  }
}
