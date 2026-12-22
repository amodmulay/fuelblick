import { describe, expect, it } from 'vitest';
import { tagsToAmenities, toAnchors, type OsmEl } from './amenities';

// 1 degree latitude ≈ 111.2 km, so this offset is N metres north of the base point.
const north = (m: number, lat = 48.15) => lat + m / 111195;
const fuel = (over: Partial<OsmEl> = {}): OsmEl => ({ type: 'node', id: 1, lat: 48.15, lon: 11.55, tags: { amenity: 'fuel', brand: 'Aral' }, ...over });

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
