import { describe, expect, it } from 'vitest';
import { costOf, toSite, type Cost, type Loc } from './ev';

describe('ev costOf', () => {
  it('keeps a gross price and adds VAT to a net one', () => {
    expect(costOf({ currency: 'EUR', elements: [{ price_components: [{ type: 'ENERGY', price: 0.55 }] }] })).toEqual({ kwh: 0.55 });
    expect(costOf({ elements: [{ price_components: [{ type: 'ENERGY', price: 0.41, tax_included: false, taxes: [{ percentage: '19' }] }] }] })).toEqual({ kwh: 0.488 });
    expect(costOf({ elements: [{ price_components: [{ type: 'ENERGY', price: 0.5, tax_included: false }] }] })).toEqual({ kwh: 0.595 });
  });
  it('gives a range when energy prices differ and ignores restricted time fees', () => {
    const c = costOf({ elements: [
      { price_components: [{ type: 'ENERGY', price: 0.47 }] }, { price_components: [{ type: 'ENERGY', price: 0.57 }] },
      { price_components: [{ type: 'TIME', price: 12 }], restrictions: { min_duration: 1800 } },
      { price_components: [{ type: 'TIME', price: 6 }] }, { price_components: [{ type: 'FLAT', price: 1 }] },
    ] });
    expect(c).toEqual({ kwh: 0.47, kwhMax: 0.57, min: 0.1, session: 1 });
  });
  it('rejects other currencies and tariffs without a usable price', () => {
    expect(costOf({ currency: 'CHF', elements: [{ price_components: [{ type: 'ENERGY', price: 0.5 }] }] })).toBeNull();
    expect(costOf({ elements: [{ price_components: [{ type: 'TIME', price: 0 }] }] })).toBeNull();
  });
});

describe('ev toSite', () => {
  const loc: Loc = {
    id: '1', name: 'X', address: 'Weg 1', postal_code: '10115', city: 'Berlin', coordinates: { latitude: 52.5, longitude: 13.4 },
    operator: { name: 'EnBW' },
    evses: [
      { status: 'AVAILABLE', connectors: [{ power_type: 'DC', max_electric_power: 150000, tariff_ids: ['a'] }] },
      { status: 'CHARGING', connectors: [{ power_type: 'AC_3_PHASE', max_electric_power: 22000, tariff_ids: ['b'] }] },
    ],
  };
  it('takes the cheapest tariff, spans to the dearest, and counts power and free plugs', () => {
    const t = new Map<string, Cost>([['a', { kwh: 0.6 }], ['b', { kwh: 0.45, min: 0.1 }]]);
    expect(toSite(loc, t)).toMatchObject({ name: 'EnBW', addr: 'Weg 1, 10115 Berlin', kw: 150, dc: true, n: 2, free: 1, cost: { kwh: 0.45, kwhMax: 0.6, min: 0.1 } });
  });
  it('has no cost when no tariff resolves, and skips a site without coordinates', () => {
    expect(toSite(loc, new Map())?.cost).toBeNull();
    expect(toSite({ ...loc, coordinates: undefined }, new Map())).toBeNull();
  });
});
