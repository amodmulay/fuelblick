// Pure parking helpers for api/parking.ts (no I/O): MobiData BW ParkAPI sites -> live places, merged with the stored OSM places.
// The OSM filter that fills the table is in scripts/lib/osm-parking.mjs.
import { meters } from './amenities.js';

export const PARKAPI = 'https://api.mobidata-bw.de/park-api/api/public/v3';

export type Kind = 'garage' | 'underground' | 'surface';
/** One car park as the app shows it. `height` in cm. `free` and `freeAt` only when live data is recent. */
export type Place = {
  id: string; lat: number; lng: number; name: string; kind: Kind; pr?: boolean; cap?: number; fee?: boolean; height?: number;
  free?: number; freeAt?: string;
};

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
const int = (v: unknown, lo: number, hi: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; };

export type Source = { id: number; uid: string; name?: string; attribution_license?: string | null; attribution_contributor?: string | null };
/** Sources without a stated licence that MobiData BW has confirmed as open (by uid). Empty until they answer. */
const CONFIRMED = new Set<string>();
const OPEN = /\bCC\b|creative commons|dl-de|datenlizenz deutschland/i;
/** Source id -> provider name, only for sources with an open licence (the same rule as SOURCES in ev.ts). */
export const openSources = (all: Source[]) => new Map(all.filter((s) => OPEN.test(s.attribution_license ?? '') || CONFIRMED.has(s.uid))
  .map((s) => [s.id, s.attribution_contributor || s.name || s.uid] as const));

export type ApiSite = {
  id: number; source_id: number; name?: string; type?: string; lat?: number | string; lon?: number | string; capacity?: number; max_height?: number | null;
  has_fee?: boolean | null; park_and_ride_type?: string[] | null;
  realtime_free_capacity?: number | null; realtime_data_updated_at?: string | null; realtime_opening_status?: string | null;
};
const TYPES: Record<string, Kind> = { UNDERGROUND: 'underground', CAR_PARK: 'garage', OFF_STREET_PARKING_GROUND: 'surface' };
/** Occupancy older than this is not shown (some sources stopped updating years ago). */
export const LIVE_MAX_MS = 30 * 60_000;

export function livePlace(s: ApiSite, now: number): Place | null {
  const kind = TYPES[s.type ?? ''], lat = Number(s.lat), lng = Number(s.lon);
  if (!kind || !lat || !lng) return null;
  const cap = int(s.capacity, 1, 30000), height = int(s.max_height, 150, 600), free = int(s.realtime_free_capacity, 0, 30000);
  const age = now - Date.parse(s.realtime_data_updated_at ?? '');
  const live = free != null && age < LIVE_MAX_MS && age > -5 * 60_000 && s.realtime_opening_status !== 'CLOSED';
  return {
    id: `m${s.id}`, lat: r5(lat), lng: r5(lng), name: (s.name ?? '').trim().slice(0, 60), kind,
    ...(s.park_and_ride_type?.some((x) => x !== 'NO') ? { pr: true } : {}),
    ...(cap != null ? { cap } : {}), ...(typeof s.has_fee === 'boolean' ? { fee: s.has_fee } : {}), ...(height ? { height } : {}),
    ...(live ? { free: cap != null ? Math.min(free, cap) : free, freeAt: s.realtime_data_updated_at! } : {}),
  };
}

const SAME_M = 60;
/** Live sites replace the nearest OSM entry within 60 m of the same sort (open lot or building) and keep its missing details. */
export function mergePlaces(osm: Place[], live: Place[]): Place[] {
  const left = new Set(osm);
  const out = live.map((l) => {
    let best: Place | null = null, bestD = SAME_M;
    for (const o of left) {
      if ((o.kind === 'surface') !== (l.kind === 'surface')) continue;
      const d = meters(l.lat, l.lng, o.lat, o.lng);
      if (d <= bestD) { best = o; bestD = d; }
    }
    if (!best) return l;
    left.delete(best);
    return { ...best, ...l, name: l.name || best.name };
  });
  return [...out, ...left];
}
