// Pure OSM amenity mapping (no I/O). api/amenities.ts runs the Overpass query and passes the elements here.
// Anchors are amenity=fuel elements; every other element attaches to its nearest anchor within 60 m.

export type AmenityKey = 'shop' | 'carwash' | 'cafe' | 'toilets' | 'ev' | 'food';
type Tags = Record<string, string>;
export type OsmEl = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Tags };
export type Anchor = { lat: number; lng: number; brand: string; items: AmenityKey[]; shop?: string };

const ORDER: AmenityKey[] = ['shop', 'carwash', 'cafe', 'toilets', 'ev', 'food'];
const MAX_M = 60, CAP = 300;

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

type Work = { lat: number; lng: number; brand: string; items: Set<AmenityKey>; shops: { d: number; name: string }[] };

export function toAnchors(els: OsmEl[]): Anchor[] {
  const works: Work[] = [];
  for (const e of els) {
    const p = pos(e);
    if (!p || e.tags?.amenity !== 'fuel') continue;
    works.push({ ...p, brand: nameOf(e.tags ?? {}), items: new Set(tagsToAmenities(e.tags, true)), shops: [] });
  }
  if (!works.length) return [];

  for (const e of els) {
    const p = pos(e);
    if (!p || e.tags?.amenity === 'fuel') continue;
    const t = e.tags ?? {}, items = tagsToAmenities(t);
    if (!items.length) continue;
    let best: Work | null = null, bestD = Infinity;
    for (const w of works) {
      const d = meters(w.lat, w.lng, p.lat, p.lng);
      if (d < bestD) { best = w; bestD = d; }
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
        lat: r5(w.lat), lng: r5(w.lng), brand: w.brand.slice(0, 24),
        items: ORDER.filter((k) => w.items.has(k)),
        ...(shop ? { shop } : {}),
      };
    })
    .filter((a) => a.items.length > 0)
    .slice(0, CAP);
}
