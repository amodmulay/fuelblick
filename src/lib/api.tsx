import { API_URL, NOMINATIM_URL } from './config';
import { reportError } from './errlog';

export type Fuel = 'e5' | 'e10' | 'diesel';
export const FUELS: { id: Fuel; label: string }[] = [
  { id: 'e5', label: 'E5' }, { id: 'e10', label: 'E10' }, { id: 'diesel', label: 'Diesel' },
];
export const fuelLabel = (f: Fuel) => FUELS.find((x) => x.id === f)!.label;

export type Station = {
  id: string; name: string; brand: string; street: string; house_number: string; post_code: string; place: string;
  lat: number; lng: number; e5: number | null; e10: number | null; diesel: number | null;
  is_open: boolean; price_at: string; dist: number; hours?: Hours;
};
export type Hours = { wholeDay: boolean; times: { text: string; start: string; end: string }[]; overrides: string[] };
export type FuelResponse = { preferred: Station | null; stations: Station[]; servedAt: string };
export type HistoryPoint = { ts: string; e5: number | null; e10: number | null; diesel: number | null };
export type Prefs = { lat: number; lng: number; label: string; fuel: Fuel; stationId: string };
type Cache = { key: string; at: number; data: FuelResponse };

const PREFS = 'tanken-prefs', CACHE = 'tanken-cache';

export function read<T>(k: string): T | null {
  try { return JSON.parse(localStorage.getItem(k) || 'null') as T | null; } catch { return null; }
}
export const loadPrefs = () => read<Prefs>(PREFS);
export const savePrefs = (p: Prefs) => localStorage.setItem(PREFS, JSON.stringify(p));
/** Cache key: grid cell of the nearby list + preferred station. */
export const keyOf = (p: Pick<Prefs, 'lat' | 'lng' | 'stationId'>) => `${snap(p.lat)},${snap(p.lng)},${p.stationId}`;
/** Last response for this preferred station, from any area, so something shows instantly on open. */
export function loadCache(p: Pick<Prefs, 'stationId'>): Cache | null {
  const c = read<Cache>(CACHE);
  return c && c.key.endsWith(`,${p.stationId}`) ? c : null;
}

/** Thrown on HTTP 429 from /api/fuel; `until` is when the server says to retry (ms epoch). */
export class RateLimited extends Error {
  constructor(public until: number) { super('rate limited'); }
}

/** Thrown on HTTP 503: the price service itself is down (not just busy). */
export class ServiceDown extends Error {
  constructor() { super('service down'); }
}

async function getJson<T>(qs: string): Promise<T> {
  const r = await fetch(`${API_URL}?${qs}`);
  if (r.status === 429) throw new RateLimited(Date.now() + (Number(r.headers.get('Retry-After')) || 60) * 1000);
  if (r.status === 503) throw new ServiceDown();
  if (!r.ok) {
    const e = new Error(`HTTP ${r.status}`);
    reportError(qs.startsWith('id=') ? 'api:station' : 'api:area', e); // the message holds only the status, never the query
    throw e;
  }
  return r.json() as Promise<T>;
}

const CELL = 0.05;
export function snap(v: number) { return (Math.round(v / CELL) * CELL).toFixed(2); }
export function km(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = Math.PI / 180, x = (bLng - aLng) * r * Math.cos(((aLat + bLat) / 2) * r), y = (bLat - aLat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
}

/** Area list (grid-snapped so the server cache is shared). The preferred station's price comes from that list when it
 * is in range; only otherwise is it asked for by id (one extra request, served from the server's shared cache). */
export async function fetchStations(p: Pick<Prefs, 'lat' | 'lng' | 'stationId'>): Promise<Cache> {
  const area = await getJson<{ stations: Station[]; servedAt: string }>(`lat=${snap(p.lat)}&lng=${snap(p.lng)}`);
  const pref = p.stationId && !area.stations.some((s) => s.id === p.stationId)
    ? await getJson<{ station: Station }>(`id=${encodeURIComponent(p.stationId)}`).catch(() => null) : null;
  const withDist = (s: Station) => ({ ...s, dist: km(p.lat, p.lng, s.lat, s.lng) });
  const all = area.stations.map(withDist);
  const stations = all.filter((s) => s.dist <= 6).sort((a, b) => a.dist - b.dist);
  // Look in the whole server list (7 km), not just the 6 km shown, or a preferred station at 6–7 km is lost.
  const preferred = pref ? withDist(pref.station) : all.find((s) => s.id === p.stationId) ?? null;
  if (preferred) recordHistory(preferred);
  const c: Cache = { key: keyOf(p), at: Date.now(), data: { preferred, stations, servedAt: area.servedAt } };
  localStorage.setItem(CACHE, JSON.stringify(c));
  return c;
}

// Opening hours for any station, on demand (tap). Uses the same 5-min CDN-cached ?id= endpoint, and keeps
// the result on the device for a day, since hours rarely change.
const HOURS = 'tanken-hours', DAY = 864e5;
export async function fetchHours(id: string): Promise<Hours | null> {
  const all = read<Record<string, { at: number; h: Hours | null }>>(HOURS) ?? {};
  const hit = all[id];
  if (hit && Date.now() - hit.at < DAY) return hit.h;
  const r = await getJson<{ station: Station }>(`id=${encodeURIComponent(id)}`);
  const h = r.station.hours ?? null;
  for (const k of Object.keys(all)) if (Date.now() - all[k].at >= DAY) delete all[k];
  all[id] = { at: Date.now(), h };
  localStorage.setItem(HOURS, JSON.stringify(all));
  return h;
}
const hm = (t: string) => t.slice(0, 5);
export function OpeningHours({ h }: { h: Hours | null | undefined }) {
  if (!h) return <span className="muted small">No opening hours published</span>;
  if (h.wholeDay) return <span className="small">Open 24 hours</span>;
  return (
    <span className="hours small">
      {h.times.map((t, i) => <span key={i}>{t.text} {hm(t.start)}–{hm(t.end)}</span>)}
      {h.overrides.map((o, i) => <span key={'o' + i} className="muted">{o}</span>)}
    </span>
  );
}

// Trend data is collected on the device: one point each time the preferred station's price changes.
const HIST = 'tanken-history';
function recordHistory(s: Station) {
  const all = read<Record<string, HistoryPoint[]>>(HIST) ?? {};
  const h = all[s.id] ?? [];
  const last = h[h.length - 1];
  if (last && last.e5 === s.e5 && last.e10 === s.e10 && last.diesel === s.diesel) return;
  h.push({ ts: new Date().toISOString(), e5: s.e5, e10: s.e10, diesel: s.diesel });
  all[s.id] = h.slice(-500);
  localStorage.setItem(HIST, JSON.stringify(all));
}
export const fetchHistory = async (id: string) => (read<Record<string, HistoryPoint[]>>(HIST) ?? {})[id] ?? [];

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
export const stationLabel = (s: Station) => `${s.brand || s.name}, ${s.place}`.slice(0, 80);
export const dist = (km: number) => `${km.toFixed(1).replace('.', ',')} km`;
