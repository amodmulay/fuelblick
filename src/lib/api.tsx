import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL, NOMINATIM_URL, PHOTON_URL, SUGGEST_URL } from './config';
import { reportError, type ErrorArea } from './errlog';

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

const MAX_CELLS = 4;
/** One area answer per 0.05° cell (`url?lat=&lng=`), kept on the device for `ttlMs`; an older copy is used when the service can't be reached. */
export async function fetchCell<T>(o: { url: string; store: string; ttlMs: number; area: ErrorArea; ok: (d: T) => boolean }, lat: number, lng: number, force = false): Promise<{ data: T; stale: boolean }> {
  const la = snap(lat), lo = snap(lng), cell = `${la},${lo}`;
  const cells = read<Record<string, { at: number; data: T }>>(o.store) ?? {};
  const hit = cells[cell];
  if (!force && hit && Date.now() - hit.at < o.ttlMs) return { data: hit.data, stale: false };
  try {
    const r = await fetch(`${o.url}?lat=${la}&lng=${lo}`);
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); reportError(o.area, e); throw e; }
    const data = (await r.json()) as T;
    if (!o.ok(data)) throw new Error('bad response');
    const kept = Object.entries({ ...cells, [cell]: { at: Date.now(), data } }).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CELLS);
    try { localStorage.setItem(o.store, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage full: skip */ }
    return { data, stale: false };
  } catch (e) {
    if (hit) return { data: hit.data, stale: true };
    throw e;
  }
}

// Opening hours for any station, on demand (tap). Uses the same 5-min CDN-cached ?id= endpoint, and keeps
// the result on the device for a month, since hours rarely change (the server re-reads them monthly too).
const HOURS = 'tanken-hours', MONTH = 30 * 864e5;
export async function fetchHours(id: string): Promise<Hours | null> {
  const all = read<Record<string, { at: number; h: Hours | null }>>(HOURS) ?? {};
  const hit = all[id];
  if (hit && Date.now() - hit.at < MONTH) return hit.h;
  const r = await getJson<{ station: Station }>(`id=${encodeURIComponent(id)}`);
  const h = r.station.hours ?? null;
  for (const k of Object.keys(all)) if (Date.now() - all[k].at >= MONTH) delete all[k];
  all[id] = { at: Date.now(), h };
  localStorage.setItem(HOURS, JSON.stringify(all));
  return h;
}
const hm = (t: string) => t.slice(0, 5);

type HoursState = { status: 'idle' | 'loading' | 'ok' | 'busy' | 'error'; hours?: Hours | null; until?: number };
/** Opening hours for one station, loaded on demand. A failure is never shown as "no hours published": a busy server
 * (429, one lookup a minute for everybody) is retried once after the wait it names, then by the Retry button. */
export function useHours(id: string, initial?: Hours) {
  const [st, set] = useState<HoursState>(initial ? { status: 'ok', hours: initial } : { status: 'idle' });
  const running = useRef(false), autos = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const again = useRef<(manual: boolean) => void>(() => {});
  const run = useCallback((manual: boolean) => {
    if (running.current) return;
    running.current = true;
    clearTimeout(timer.current);
    if (manual) autos.current = 0;
    set({ status: 'loading' });
    fetchHours(id).then((hours) => set({ status: 'ok', hours }), (e) => {
      if (e instanceof RateLimited) {
        set({ status: 'busy', until: e.until });
        const wait = e.until - Date.now();
        if (autos.current++ < 1 && wait <= 90_000) timer.current = setTimeout(() => again.current(false), Math.max(1000, wait) + 500);
      } else set({ status: 'error' });
    }).finally(() => { running.current = false; });
  }, [id]);
  again.current = run;
  useEffect(() => () => clearTimeout(timer.current), []);
  /** Start loading unless it is loaded or loading already. */
  const load = useCallback(() => { if (st.status !== 'ok') run(true); }, [st.status, run]);
  return { st, load, retry: () => run(true) };
}

export function HoursBody({ v }: { v: ReturnType<typeof useHours> }) {
  const { st, retry } = v;
  if (st.status === 'ok') return <OpeningHours h={st.hours} />;
  if (st.status === 'busy' || st.status === 'error') {
    const t = st.until ? new Date(st.until).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
    return <span className="small"><span className="muted">{st.status === 'busy' ? `Price service busy, retrying shortly (after ${t})` : 'Could not load opening hours'}</span>{' '}
      <button className="btn box" onClick={retry}>Retry</button></span>;
  }
  return <span className="muted small">Loading…</span>;
}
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

export type Place = { lat: number; lng: number; label: string };

export type Suggestions = { items: Place[]; by: 'locationiq' | 'photon' };

/** Typo-tolerant suggestions while typing: our /api/suggest (LocationIQ) first, the public Photon service as a backup. Throws if both fail. */
export async function suggest(q: string, signal?: AbortSignal): Promise<Suggestions> {
  try {
    const r = await fetch(`${SUGGEST_URL}?q=${encodeURIComponent(q.toLowerCase())}`, { signal });
    if (r.ok) return { items: ((await r.json()) as { items: Place[] }).items, by: 'locationiq' };
  } catch (e) { if (signal?.aborted) throw e; }
  return { items: await photon(q, signal), by: 'photon' };
}

/** Suggestions for the text being typed: after a short pause, from 3 characters; a newer keystroke cancels the older request. */
export function useSuggestions(q: string) {
  const [s, setS] = useState<Suggestions & { failed: boolean }>({ items: [], by: 'locationiq', failed: false });
  useEffect(() => {
    const t = q.trim();
    if (t.length < 3) { setS((o) => ({ ...o, items: [], failed: false })); return; }
    const ac = new AbortController();
    const id = setTimeout(() => { suggest(t, ac.signal).then((r) => setS({ ...r, failed: false })).catch(() => { if (!ac.signal.aborted) setS((o) => ({ ...o, items: [], failed: true })); }); }, 500);
    return () => { clearTimeout(id); ac.abort(); };
  }, [q]);
  return s;
}

async function photon(q: string, signal?: AbortSignal): Promise<Place[]> {
  const r = await fetch(`${PHOTON_URL}?lang=de&limit=6&bbox=5.8,47.2,15.1,55.1&q=${encodeURIComponent(q)}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(4000)]) : AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error('suggest');
  const j = (await r.json()) as { features?: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const f of j.features ?? []) {
    const p = f.properties;
    if (p.countrycode && p.countrycode !== 'DE') continue;
    const street = p.street ? `${p.street}${p.housenumber ? ' ' + p.housenumber : ''}` : p.name;
    const town = [p.postcode, p.city || p.district || p.county].filter(Boolean).join(' ');
    const label = [street, town].filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).join(', ') || p.state || '';
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], label });
  }
  return out;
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
