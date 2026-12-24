// Pure OSM amenity mapping (no I/O). api/amenities.ts reads pre-imported rows from Supabase (scripts/import-amenities.mjs
// builds them from a Geofabrik extract); the importer and tests call buildAnchorRows directly.
// Anchors are amenity=fuel elements; every other element attaches to its nearest anchor within 60 m.
// Erasable TypeScript only: scripts/import-amenities.mjs runs this file directly under Node 24.

export type AmenityKey = 'shop' | 'carwash' | 'cafe' | 'toilets' | 'ev' | 'food';
type Tags = Record<string, string>;
export type OsmEl = { type: string; id: number; osmId?: string; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Tags };
export type Anchor = { lat: number; lng: number; brand: string; items: AmenityKey[]; shop?: string };
export type AnchorRow = Anchor & { osmId: string };

const ORDER: AmenityKey[] = ['shop', 'carwash', 'cafe', 'toilets', 'ev', 'food'];
const MAX_M = 60, CAP = 300;
const BUCKET = 500; // 0.002 deg: a 60 m radius never reaches past the 3x3 neighbouring buckets

/** Equirectangular distance in metres (fine at station scale). */
export function meters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = Math.PI / 180, x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}

/** Amenity keys for one element's tags. On a fuel element itself, car_wash=yes and toilets=yes also count. */
export function tagsToAmenities(tags: Tags = {}, onFuel = false): AmenityKey[] {
  const a = tags.amenity, out = new Set<AmenityKey>();
  if (tags.shop || a === 'marketplace') out.add('shop');
  if (a === 'car_wash') out.add('carwash');
  if (a === 'cafe') out.add('cafe');
  if (a === 'toilets') out.add('toilets');
  if (a === 'charging_station') out.add('ev');
  if (a === 'restaurant' || a === 'fast_food') out.add('food');
  if (onFuel && tags.car_wash === 'yes') out.add('carwash');
  if (onFuel && tags.toilets === 'yes') out.add('toilets');
  return ORDER.filter((k) => out.has(k));
}

const pos = (e: OsmEl): { lat: number; lng: number } | null => {
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const nameOf = (t: Tags) => [t.brand, t.name, t.operator].map((s) => s?.trim()).find(Boolean) ?? '';

type Work = { lat: number; lng: number; brand: string; osmId: string; idx: number; items: Set<AmenityKey>; shops: { d: number; name: string }[] };

/**
 * Anchors (one per fuel element with at least one item) with their OSM id, uncapped. Every other element attaches to the
 * nearest anchor within 60 m; ties go to the earlier fuel element.
 */
export function buildAnchorRows(fuel: OsmEl[], others: Iterable<OsmEl>): AnchorRow[] {
  const works: Work[] = [], grid = new Map<string, Work[]>();
  for (const e of fuel) {
    const p = pos(e);
    if (!p || e.tags?.amenity !== 'fuel') continue;
    const w: Work = { ...p, brand: nameOf(e.tags ?? {}), osmId: e.osmId ?? '', idx: works.length, items: new Set(tagsToAmenities(e.tags, true)), shops: [] };
    works.push(w);
    const k = `${Math.floor(p.lat * BUCKET)},${Math.floor(p.lng * BUCKET)}`;
    const cell = grid.get(k);
    if (cell) cell.push(w); else grid.set(k, [w]);
  }
  if (!works.length) return [];

  for (const e of others) {
    const p = pos(e);
    if (!p || e.tags?.amenity === 'fuel') continue;
    const t = e.tags ?? {}, items = tagsToAmenities(t);
    if (!items.length) continue;
    const ci = Math.floor(p.lat * BUCKET), cj = Math.floor(p.lng * BUCKET);
    let best: Work | null = null, bestD = Infinity;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const w of grid.get(`${ci + di},${cj + dj}`) ?? []) {
        const d = meters(w.lat, w.lng, p.lat, p.lng);
        if (d < bestD || (d === bestD && best && w.idx < best.idx)) { best = w; bestD = d; }
      }
    }
    if (!best || bestD > MAX_M) continue;
    items.forEach((k) => best!.items.add(k));
    const name = nameOf(t);
    if (items.includes('shop') && name) best.shops.push({ d: bestD, name: name.slice(0, 24) });
  }

  return works
    .map((w) => {
      const shop = [...w.shops].sort((a, b) => a.d - b.d)[0]?.name;
      return {
        lat: r5(w.lat), lng: r5(w.lng), brand: w.brand.slice(0, 24), osmId: w.osmId,
        items: ORDER.filter((k) => w.items.has(k)),
        ...(shop ? { shop } : {}),
      };
    })
    .filter((a) => a.items.length > 0);
}

export function toAnchors(els: OsmEl[], cap = CAP): Anchor[] {
  const fuel = els.filter((e) => e.tags?.amenity === 'fuel'), others = els.filter((e) => e.tags?.amenity !== 'fuel');
  return buildAnchorRows(fuel, others).map(({ osmId: _osmId, ...a }) => a).slice(0, cap);
}

/** Grid cell index of a coordinate: floor(v / 0.05). Stations and lookups use the same cells. */
export const cellOf = (v: number): number => Math.floor(+(v * 20).toFixed(6));

/**
 * Cells (0.05 deg) to read around a user's grid point. Covers 9.8 km north/south, 8.9 km east/west at 48°N
 * and 8.6 km east/west at 55°N. Assumes (lat, lng) is on the 0.05 grid, which api/amenities.ts enforces.
 */
export function neighbourCells(lat: number, lng: number): { latMin: number; latMax: number; lngMin: number; lngMax: number } {
  const ci = Math.round(lat * 20), cj = Math.round(lng * 20);
  return { latMin: ci - 2, latMax: ci + 1, lngMin: cj - 3, lngMax: cj + 2 };
}

/** Rows sorted by distance from (lat, lng), nearest first, at most `cap`. Stable on ties. */
export function pickNearest<T extends { lat: number; lng: number }>(rows: T[], lat: number, lng: number, cap = 300): T[] {
  return rows
    .map((r) => ({ r, d: meters(lat, lng, r.lat, r.lng) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, cap)
    .map((x) => x.r);
}
