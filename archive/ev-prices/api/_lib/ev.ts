// EV charging prices from the open MobiData BW OCPDB (OCPI, no key, no registration). Pure helpers for api/ev.ts.
// Only ad-hoc prices that operators publish under AFIR (Mobilithek feeds, republished by MobiData BW) are used.
export const OCPDB = 'https://api.mobidata-bw.de/ocpdb/api/public';

// Sources that state an open licence in /v1/sources: CC0 or CC BY 4.0. eulektro and midorion state none, so they are left out.
export const SOURCES = [
  'datex2_chargecloud', 'datex2_e_clearing_net', 'datex2_ecomovement', 'datex2_enbw', 'datex2_ewe',
  'datex2_inergia', 'datex2_smatrics', 'datex2_taubert', 'datex2_tesla', 'datex2_wirelane',
];

const VAT = 19;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

type Comp = { type?: string; price?: number; tax_included?: boolean; taxes?: { percentage?: string | number }[] };
export type Tariff = { original_id?: string; currency?: string; elements?: { price_components?: Comp[]; restrictions?: unknown }[] };

/** What one charge costs (gross, EUR): per kWh (a range when plugs or times differ), per minute and per session. */
export type Cost = { kwh?: number; kwhMax?: number; min?: number; session?: number };

/** Operators publish net or gross; net prices (tax_included false) get their VAT rate, or 19 % when none is given. */
function gross(c: Comp): number | null {
  if (typeof c.price !== 'number' || !Number.isFinite(c.price) || c.price < 0) return null;
  if (c.tax_included !== false) return c.price;
  const v = Number(c.taxes?.[0]?.percentage);
  return c.price * (1 + (v > 0 ? v : VAT) / 100);
}

/** Summarises one tariff. Time and session fees count only when they always apply (no restriction such as "after 30 min"). */
export function costOf(t: Tariff): Cost | null {
  if (t.currency && t.currency !== 'EUR') return null;
  const kwh: number[] = [];
  let min: number | undefined, session: number | undefined;
  for (const el of t.elements ?? []) {
    for (const c of el.price_components ?? []) {
      const g = gross(c);
      if (g == null) continue;
      if (c.type === 'ENERGY') kwh.push(r3(g));
      else if (!el.restrictions && c.type === 'TIME' && g > 0) min ??= r2(g / 60); // OCPI prices time per hour
      else if (!el.restrictions && c.type === 'FLAT' && g > 0) session ??= r2(g);
    }
  }
  if (!kwh.length && session == null) return null;
  const lo = kwh.length ? Math.min(...kwh) : undefined, hi = kwh.length ? Math.max(...kwh) : undefined;
  return { ...(lo != null ? { kwh: lo } : {}), ...(hi != null && hi !== lo ? { kwhMax: hi } : {}), ...(min != null ? { min } : {}), ...(session != null ? { session } : {}) };
}

type Connector = { power_type?: string; max_electric_power?: number; tariff_ids?: string[] };
type Evse = { status?: string; connectors?: Connector[] };
export type Loc = {
  id: string; source?: string; name?: string; address?: string; postal_code?: string; city?: string;
  coordinates?: { latitude?: number; longitude?: number }; operator?: { name?: string } | null; evses?: Evse[];
};

/** One charging site as the app shows it. `kw` is the highest power, `free` the plugs reported available right now. */
export type Site = {
  id: string; name: string; addr: string; lat: number; lng: number;
  kw: number; dc: boolean; n: number; free: number; cost: Cost | null;
};

/** The cheapest tariff of the site wins; the range's top is the dearest price of any of its tariffs. */
export function toSite(l: Loc, tariffs: Map<string, Cost>): Site | null {
  const lat = l.coordinates?.latitude, lng = l.coordinates?.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  let kw = 0, dc = false, free = 0, best: Cost | null = null, top = 0;
  const evses = l.evses ?? [];
  for (const e of evses) {
    if (e.status === 'AVAILABLE') free++;
    for (const c of e.connectors ?? []) {
      kw = Math.max(kw, Math.round((c.max_electric_power ?? 0) / 1000));
      if (c.power_type === 'DC') dc = true;
      for (const id of c.tariff_ids ?? []) {
        const t = tariffs.get(id);
        if (!t) continue;
        top = Math.max(top, t.kwhMax ?? t.kwh ?? 0);
        if (t.kwh != null && (best?.kwh == null || t.kwh < best.kwh)) best = t;
        else if (!best) best = t;
      }
    }
  }
  let cost: Cost | null = null;
  if (best) {
    const { kwhMax: _drop, ...rest } = best;
    cost = { ...rest, ...(best.kwh != null && top > best.kwh ? { kwhMax: top } : {}) };
  }
  const addr = `${l.address ?? ''}, ${l.postal_code ?? ''} ${l.city ?? ''}`.replace(/\s+/g, ' ').replace(/^,\s*|\s*,\s*$/g, '').trim();
  return { id: l.id, name: (l.operator?.name || l.name || 'Charging point').slice(0, 60), addr, lat, lng, kw, dc, n: evses.length, free, cost };
}
