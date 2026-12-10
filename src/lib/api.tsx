import { API_URL, NOMINATIM_URL } from './config';

export type Fuel = 'e5' | 'e10' | 'diesel';
export const FUELS: { id: Fuel; label: string }[] = [
  { id: 'e5', label: 'E5' }, { id: 'e10', label: 'E10' }, { id: 'diesel', label: 'Diesel' },
];
export const fuelLabel = (f: Fuel) => FUELS.find((x) => x.id === f)!.label;

export type Station = {
  id: string; name: string; brand: string; street: string; house_number: string; post_code: string; place: string;
  lat: number; lng: number; e5: number | null; e10: number | null; diesel: number | null;
  is_open: boolean; price_at: string; dist: number;
};
export type FuelResponse = { preferred: Station | null; stations: Station[]; servedAt: string };
export type HistoryPoint = { ts: string; e5: number | null; e10: number | null; diesel: number | null };
export type Prefs = { lat: number; lng: number; label: string; fuel: Fuel; stationId: string };
type Cache = { key: string; at: number; data: FuelResponse };

const PREFS = 'tanken-prefs', CACHE = 'tanken-cache';

function read<T>(k: string): T | null {
  try { return JSON.parse(localStorage.getItem(k) || 'null') as T | null; } catch { return null; }
}
export const loadPrefs = () => read<Prefs>(PREFS);
export const savePrefs = (p: Prefs) => localStorage.setItem(PREFS, JSON.stringify(p));
const keyOf = (p: Pick<Prefs, 'lat' | 'lng' | 'stationId'>) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)},${p.stationId}`;
export function loadCache(p: Prefs): Cache | null {
  const c = read<Cache>(CACHE);
  return c && c.key === keyOf(p) ? c : null;
}

async function getJson<T>(qs: string): Promise<T> {
  const r = await fetch(`${API_URL}?${qs}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

/** Fetch stations for a location; stores the result in the cache when a preferred station is part of the key. */
export async function fetchStations(p: Pick<Prefs, 'lat' | 'lng' | 'stationId'>): Promise<Cache> {
  const qs = new URLSearchParams({ lat: String(p.lat), lng: String(p.lng) });
  if (p.stationId) qs.set('pref', p.stationId);
  const c: Cache = { key: keyOf(p), at: Date.now(), data: await getJson<FuelResponse>(qs.toString()) };
  localStorage.setItem(CACHE, JSON.stringify(c));
  return c;
}
export const fetchHistory = (id: string) =>
  getJson<{ history: HistoryPoint[] }>(`history=${encodeURIComponent(id)}`).then((r) => r.history);

export async function geocode(q: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const r = await fetch(`${NOMINATIM_URL}?format=json&limit=1&countrycodes=de&q=${encodeURIComponent(q)}`);
  const j = (await r.json()) as { lat: string; lon: string; display_name: string }[];
  return j[0] ? { lat: +j[0].lat, lng: +j[0].lon, label: j[0].display_name.split(',').slice(0, 2).join(',').trim() } : null;
}

export const priceOf = (s: Station, f: Fuel) => s[f];

/** German pump style: 1,79 with the third decimal superscripted. */
export function Price({ v }: { v: number | null }) {
  if (v == null) return <span className="muted">–</span>;
  const n = Math.round(v * 1000), s = String(n).padStart(4, '0');
  return <span className="price">{s.slice(0, -3)},{s.slice(-3, -1)}<sup>{s.slice(-1)}</sup></span>;
}

export function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
export const address = (s: Station) => `${s.street} ${s.house_number}, ${s.post_code} ${s.place}`.replace(/\s+/g, ' ').trim();
export const dist = (km: number) => `${km.toFixed(1).replace('.', ',')} km`;
