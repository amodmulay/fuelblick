import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { featureToEl, ringArea } from './osm-import.mjs';
// @ts-expect-error plain JS module
import { csvRow, heightCm, osmPlace, parkingFinishSql } from './osm-parking.mjs';

const el = (tags: Record<string, string>, area = 0) => ({ osmId: 'w1', lat: 48.13712, lon: 11.57543, tags: { amenity: 'parking', ...tags }, area });

describe('osmPlace', () => {
  it('keeps garages, park and ride, and large open lots', () => {
    expect(osmPlace(el({ parking: 'underground', fee: 'yes', maxheight: '2,1 m', capacity: '120' }))).toMatchObject({ kind: 'underground', fee: true, height: 210, cap: 120 });
    expect(osmPlace(el({ park_ride: 'yes', capacity: '5' }))).toMatchObject({ kind: 'surface', pr: true });
    expect(osmPlace(el({ parking: 'surface' }, 800))).toMatchObject({ kind: 'surface' });
  });
  it('drops private, customer-only, roadside and small ones', () => {
    for (const t of [{ parking: 'multi-storey', access: 'customers' }, { parking: 'underground', access: 'private' }, { parking: 'street_side', capacity: '50' }, { parking: 'underground', name: 'Kundenparkplatz' }, { parking: 'multi-storey', name: 'Fahrradparkhaus' }]) expect(osmPlace(el(t, 5000))).toBeNull();
    expect(osmPlace(el({ capacity: '8' }, 5000))).toBeNull();
    expect(osmPlace(el({}, 200))).toBeNull();
  });
  it('reads heights only when clear', () => { expect([heightCm('2'), heightCm('1.95'), heightCm('default'), heightCm('7\'2"')]).toEqual([200, 195, undefined, undefined]); });
});

describe('extract to CSV', () => {
  it('turns osmium area ids into way and relation ids, and measures the area', () => {
    const ring = [[11.5, 48.1], [11.501, 48.1], [11.501, 48.101], [11.5, 48.101], [11.5, 48.1]];
    const g = { type: 'MultiPolygon', coordinates: [[ring]] };
    expect(featureToEl({ id: 'a154', geometry: g, properties: {} })).toMatchObject({ osmId: 'w77', type: 'way', id: 77 });
    expect(featureToEl({ id: 'a155', geometry: g, properties: {} })).toMatchObject({ osmId: 'r77', type: 'relation' });
    expect(ringArea(g)).toBeGreaterThan(8200);
    expect(ringArea(g)).toBeLessThan(8300);
  });
  it('quotes names and leaves unknown values empty', () => {
    expect(csvRow(osmPlace(el({ parking: 'multi-storey', name: 'Am "Markt", Mitte' })))).toBe('w1,48.13712,11.57543,962,231,"Am ""Markt"", Mitte",garage,false,,,');
    expect(parkingFinishSql(3)).toContain('<> 3');
  });
});
