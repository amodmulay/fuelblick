// Electric mode: EV charging prices from our /api/ev (open MobiData BW data, no key). Kept apart from the fuel code on purpose:
// the mode is its own device setting, so fuel preferences, push and analytics are untouched.
import { EV_URL } from './config';
import { reportError } from './errlog';
import { km, read, snap } from './api';

export type Mode = 'fuel' | 'ev';
const MODE = 'tanken-mode';
export const loadMode = (): Mode => { try { return localStorage.getItem(MODE) === 'ev' ? 'ev' : 'fuel'; } catch { return 'fuel'; } };
export const saveMode = (m: Mode) => { try { localStorage.setItem(MODE, m); } catch { /* private mode: not remembered */ } };

// The preferred charging site (a snapshot of its Site, so the hero can show even before the list is loaded).
const PREF = 'tanken-ev-pref';
export const loadEvPref = (): Site | null => read<Site>(PREF);
export const saveEvPref = (s: Site | null) => { try { if (s) localStorage.setItem(PREF, JSON.stringify(s)); else localStorage.removeItem(PREF); } catch { /* not remembered */ } };

export type Cost = { kwh?: number; kwhMax?: number; min?: number; session?: number };
export type Site = { id: string; name: string; addr: string; lat: number; lng: number; kw: number; dc: boolean; n: number; free: number; cost: Cost | null };
export type EvData = { sites: Site[]; at: string };

const CACHE = 'tanken-ev', TTL_MS = 15 * 60_000, MAX_CELLS = 4;
type Cells = Record<string, { at: number; data: EvData }>;

/** One area list per 0.05° cell, kept on the device for 15 minutes; an older copy is used when the service can't be reached. */
export async function fetchEv(lat: number, lng: number, force = false): Promise<{ data: EvData; stale: boolean }> {
  const la = snap(lat), lo = snap(lng), cell = `${la},${lo}`;
  const cells = read<Cells>(CACHE) ?? {};
  const hit = cells[cell];
  if (!force && hit && Date.now() - hit.at < TTL_MS) return { data: hit.data, stale: false };
  try {
    const r = await fetch(`${EV_URL}?lat=${la}&lng=${lo}`);
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); reportError('api:ev', e); throw e; }
    const data = (await r.json()) as EvData;
    if (!Array.isArray(data.sites)) throw new Error('bad ev response');
    const next: Cells = { ...cells, [cell]: { at: Date.now(), data } };
    const kept = Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CELLS);
    try { localStorage.setItem(CACHE, JSON.stringify(Object.fromEntries(kept))); } catch { /* storage full: skip */ }
    return { data, stale: false };
  } catch (e) {
    if (hit) return { data: hit.data, stale: true };
    throw e;
  }
}

const de = (n: number, d = 2) => n.toFixed(d).replace('.', ',');

/** "0,49", or "0,47–0,57" when plugs or times differ. */
export const kwhText = (c: Cost) => c.kwh == null ? '' : c.kwhMax != null ? `${de(c.kwh)}–${de(c.kwhMax)}` : de(c.kwh);
/** Fees on top of the energy price, e.g. "+ 0,10 €/min · 1,00 € per session". */
export const extraText = (c: Cost) => [c.min != null ? `+ ${de(c.min)} €/min` : '', c.session != null ? `${c.kwh == null ? '' : '+ '}${de(c.session)} € per session` : ''].filter(Boolean).join(' · ');

/** Sites within 5 km, priced ones first (cheapest first), the rest by distance. */
export function rank(sites: Site[], lat: number, lng: number): (Site & { dist: number })[] {
  return sites.map((s) => ({ ...s, dist: km(lat, lng, s.lat, s.lng) })).filter((s) => s.dist <= 5)
    .sort((a, b) => (a.cost?.kwh ?? Infinity) - (b.cost?.kwh ?? Infinity) || a.dist - b.dist);
}
