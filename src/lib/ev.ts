// Electric mode: EV charging prices from our /api/ev (open MobiData BW data, no key). Kept apart from the fuel code on purpose:
// the mode is its own device setting, so fuel preferences, push and analytics are untouched.
import { EV_URL } from './config';
import { fetchCell, km, read } from './api';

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

/** Charging sites around a place, kept on the device for 15 minutes per area. */
export const fetchEv = (lat: number, lng: number, force = false) =>
  fetchCell<EvData>({ url: EV_URL, store: 'tanken-ev', ttlMs: 15 * 60_000, area: 'api:ev', ok: (d) => Array.isArray(d.sites) }, lat, lng, force);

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
