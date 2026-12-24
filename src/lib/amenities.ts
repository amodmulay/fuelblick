// Station amenities from OpenStreetMap, via our /api/amenities. Best effort: every failure means "no amenities shown".
import { AMENITIES_URL } from './config';
import { km, read, snap, type Station } from './api';

export type AmenityKey = 'shop' | 'carwash' | 'cafe' | 'toilets' | 'ev' | 'food';
export type Anchor = { lat: number; lng: number; brand: string; items: AmenityKey[]; shop?: string };

export const LABEL: Record<AmenityKey, string> = { shop: 'Shop', carwash: 'Car wash', cafe: 'Café', toilets: 'WC', ev: 'EV', food: 'Food' };

const CACHE = 'tanken-amen', DAY_MS = 86_400_000, MAX_CELLS = 20, MAX_M = 60;
type Cells = Record<string, { at: number; anchors: Anchor[] }>;

const norm = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const loosely = (a: string, b: string) => !!a && !!b && (a.includes(b) || b.includes(a));

/** Nearest anchor within 60 m of the station; when several are that close, one whose brand loosely matches wins. */
export function matchStation(s: Station, anchors: Anchor[]): Anchor | null {
  const brand = norm(s.brand);
  let best: Anchor | null = null, bestD = Infinity, bestBrand = false;
  for (const a of anchors) {
    const d = km(s.lat, s.lng, a.lat, a.lng) * 1000;
    if (d > MAX_M) continue;
    const b = loosely(brand, norm(a.brand));
    if (!best || (b && !bestBrand) || (b === bestBrand && d < bestD)) { best = a; bestD = d; bestBrand = b; }
  }
  return best;
}

/** Display labels for a station's matched anchor; the OSM shop name replaces the generic 'Shop' when known. */
export type Tag = { key: AmenityKey; label: string };
export function tagsFor(s: Station, anchors: Anchor[]): Tag[] {
  const a = matchStation(s, anchors);
  return a ? a.items.map((key) => ({ key, label: key === 'shop' && a.shop ? a.shop : LABEL[key] })) : [];
}

/** Never throws; [] on any failure. Cached for a day per 0.05° cell on this device. */
export async function fetchAmenities(lat: number, lng: number): Promise<Anchor[]> {
  const la = snap(lat), lo = snap(lng), cell = `${la},${lo}`;
  try {
    const cells = read<Cells>(CACHE) ?? {};
    const hit = cells[cell];
    if (hit && Date.now() - hit.at < DAY_MS) return hit.anchors;
    const r = await fetch(`${AMENITIES_URL}?lat=${la}&lng=${lo}`);
    if (!r.ok) return [];
    const j = (await r.json()) as { anchors?: Anchor[] };
    const anchors = Array.isArray(j.anchors) ? j.anchors : [];
    // Keep the newest cells only, so the entry stays small.
    const next: Cells = { ...cells, [cell]: { at: Date.now(), anchors } };
    const kept = Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CELLS);
    localStorage.setItem(CACHE, JSON.stringify(Object.fromEntries(kept)));
    return anchors;
  } catch {
    return [];
  }
}
