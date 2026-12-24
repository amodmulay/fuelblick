import { describe, expect, it } from 'vitest';
import { buildAnchorRows, cellOf, meters, neighbourCells, pickNearest, tagsToAmenities, toAnchors, type OsmEl } from './amenities';

// 1 degree latitude ≈ 111.2 km, so this offset is N metres north of the base point.
const north = (m: number, lat = 48.15) => lat + m / 111195;
const fuel = (over: Partial<OsmEl> = {}): OsmEl => ({ type: 'node', id: 1, lat: 48.15, lon: 11.55, tags: { amenity: 'fuel', brand: 'Aral' }, ...over });
// Point dN metres north and dE metres east of (lat, lng), equirectangular like meters().
const offset = (lat: number, lng: number, dN: number, dE: number) =>
  ({ lat: lat + dN / 111195, lng: lng + dE / (111195 * Math.cos((lat * Math.PI) / 180)) });

describe('amenities', () => {
  it('attaches a REWE To Go shop 30 m away and uses its name as the shop text', () => {
    const els: OsmEl[] = [
      fuel({ tags: { amenity: 'fuel', brand: 'Aral', shop: 'convenience' } }),
      { type: 'node', id: 2, lat: north(30), lon: 11.55, tags: { shop: 'convenience', brand: 'REWE To Go' } },
    ];
    const [a] = toAnchors(els);
    expect(a.items).toEqual(['shop']);
    expect(a.shop).toBe('REWE To Go');
    expect(a.brand).toBe('Aral');
    expect(a.lat).toBe(48.15);
  });

  it('rejects a car wash 100 m away', () => {
    const els: OsmEl[] = [fuel(), { type: 'node', id: 3, lat: north(100), lon: 11.55, tags: { amenity: 'car_wash' } }];
    expect(toAnchors(els)).toEqual([]);
  });

  it('maps cafe, toilets and charging_station to their keys', () => {
    expect(tagsToAmenities({ amenity: 'cafe' })).toEqual(['cafe']);
    expect(tagsToAmenities({ amenity: 'toilets' })).toEqual(['toilets']);
    expect(tagsToAmenities({ amenity: 'charging_station' })).toEqual(['ev']);
    expect(tagsToAmenities({ amenity: 'car_wash' })).toEqual(['carwash']);
    expect(tagsToAmenities({ amenity: 'fast_food' })).toEqual(['food']);
    expect(tagsToAmenities({ amenity: 'marketplace' })).toEqual(['shop']);
    expect(tagsToAmenities({ amenity: 'fuel', car_wash: 'yes', toilets: 'yes' }, true)).toEqual(['carwash', 'toilets']);
    expect(tagsToAmenities({ amenity: 'fuel', car_wash: 'yes' })).toEqual([]);
  });

  it('positions a way by its center', () => {
    const els: OsmEl[] = [
      { type: 'way', id: 4, center: { lat: 48.15, lon: 11.55 }, tags: { amenity: 'fuel', brand: 'Shell' } },
      { type: 'node', id: 5, lat: north(20), lon: 11.55, tags: { amenity: 'cafe', name: 'Bäckerei' } },
    ];
    const [a] = toAnchors(els);
    expect(a).toMatchObject({ lat: 48.15, lng: 11.55, brand: 'Shell', items: ['cafe'] });
    expect(a.shop).toBeUndefined();
  });

  it('returns [] for empty input', () => {
    expect(toAnchors([])).toEqual([]);
  });
});

describe('grid cells and nearest lookup', () => {
  it('cellOf is floor(v / 0.05) without float noise', () => {
    expect(cellOf(48.15)).toBe(963);
    expect(cellOf(11.55)).toBe(231);
    expect(cellOf(48.1499999)).toBe(962);
    expect(cellOf(47.2)).toBe(944);
  });

  it('neighbourCells covers the documented window', () => {
    expect(neighbourCells(48.15, 11.55)).toEqual({ latMin: 961, latMax: 964, lngMin: 228, lngMax: 233 });
  });

  it.each([[48.15, 11.55], [54.95, 9.05]])('neighbourCells covers stations 9.8 km N/S and 8.9 km E/W of %s/%s', (lat, lng) => {
    const b = neighbourCells(lat, lng);
    const inside = (p: { lat: number; lng: number }) =>
      cellOf(p.lat) >= b.latMin && cellOf(p.lat) <= b.latMax && cellOf(p.lng) >= b.lngMin && cellOf(p.lng) <= b.lngMax;
    for (const [dN, dE] of [[9800, 0], [-9800, 0], [0, 8900], [0, -8900]]) {
      const p = offset(lat, lng, dN, dE);
      expect(meters(lat, lng, p.lat, p.lng)).toBeCloseTo(Math.hypot(dN, dE), -1);
      expect(inside(p)).toBe(true);
    }
  });

  it('pickNearest sorts by distance, caps, is stable on ties and [] for empty', () => {
    const rows = [
      { id: 'far', lat: 48.2, lng: 11.55 },
      { id: 'tieA', lat: 48.16, lng: 11.55 },
      { id: 'near', lat: 48.151, lng: 11.55 },
      { id: 'tieB', lat: 48.16, lng: 11.55 },
    ];
    expect(pickNearest(rows, 48.15, 11.55).map((r) => r.id)).toEqual(['near', 'tieA', 'tieB', 'far']);
    expect(pickNearest(rows, 48.15, 11.55, 2).map((r) => r.id)).toEqual(['near', 'tieA']);
    expect(pickNearest([], 48.15, 11.55)).toEqual([]);
  });
});

describe('buildAnchorRows', () => {
  it('matches toAnchors and carries the OSM id', () => {
    const els: OsmEl[] = [
      fuel({ osmId: 'n1', tags: { amenity: 'fuel', brand: 'Aral', shop: 'convenience' } }),
      { type: 'node', id: 2, osmId: 'n2', lat: north(30), lon: 11.55, tags: { shop: 'convenience', brand: 'REWE To Go' } },
      { type: 'way', id: 4, osmId: 'w4', center: { lat: 48.2, lon: 11.6 }, tags: { amenity: 'fuel', brand: 'Shell', toilets: 'yes' } },
      { type: 'node', id: 5, osmId: 'n5', lat: north(20, 48.2), lon: 11.6, tags: { amenity: 'cafe' } },
    ];
    const rows = buildAnchorRows(
      els.filter((e) => e.tags?.amenity === 'fuel'),
      els.filter((e) => e.tags?.amenity !== 'fuel'),
    );
    expect(rows.map(({ osmId, ...a }) => ({ osmId, ...a }))).toEqual([
      { osmId: 'n1', lat: 48.15, lng: 11.55, brand: 'Aral', items: ['shop'], shop: 'REWE To Go' },
      { osmId: 'w4', lat: 48.2, lng: 11.6, brand: 'Shell', items: ['cafe', 'toilets'] },
    ]);
    expect(rows.map(({ osmId, ...a }) => a)).toEqual(toAnchors(els));
  });

  it('attaches an amenity 59 m away across a bucket boundary, not one 61 m away', () => {
    // Bucket boundary at 48.152 (0.002 deg grid): the fuel station sits just north of it.
    const base = 48.1521;
    const station = fuel({ osmId: 'n1', lat: base }), cafe = (m: number): OsmEl => ({ type: 'node', id: 2, lat: north(m, base), lon: 11.55, tags: { amenity: 'cafe' } });
    expect(buildAnchorRows([station], [cafe(-59)]).map((r) => r.items)).toEqual([['cafe']]);
    expect(buildAnchorRows([station], [cafe(-61)])).toEqual([]);
  });

  it('attaches an amenity to the closer of two fuel elements 50 m apart', () => {
    const fuels = [fuel({ osmId: 'n1' }), fuel({ id: 2, osmId: 'n2', lat: north(50) })];
    const cafe: OsmEl = { type: 'node', id: 3, lat: north(40), lon: 11.55, tags: { amenity: 'cafe' } }; // 40 m from n1, 10 m from n2
    const rows = buildAnchorRows(fuels, [cafe]);
    expect(rows.map((r) => [r.osmId, r.items])).toEqual([['n2', ['cafe']]]);
  });

  it('toAnchors caps the result at the given count', () => {
    const els: OsmEl[] = [0, 0.01, 0.02].map((d, i) => fuel({ id: i + 1, lat: 48.15 + d, tags: { amenity: 'fuel', car_wash: 'yes' } }));
    expect(toAnchors(els)).toHaveLength(3);
    expect(toAnchors(els, 2)).toHaveLength(2);
  });
});
