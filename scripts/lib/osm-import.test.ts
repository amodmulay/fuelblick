import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildAnchorRows, tagsToAmenities, type OsmEl } from '../../api/_lib/amenities.ts';
import { chunkSql, featureToEl, finishSql, keepShop, toSqlRow } from './osm-import.mjs';

const here = dirname(fileURLToPath(import.meta.url));

describe('featureToEl', () => {
  it('maps a Point to a node element', () => {
    const el = featureToEl({ id: 'n1', properties: { amenity: 'fuel', brand: 'Aral' }, geometry: { type: 'Point', coordinates: [11.55, 48.15] } });
    expect(el).toEqual({ type: 'node', id: 1, osmId: 'n1', lat: 48.15, lon: 11.55, tags: { amenity: 'fuel', brand: 'Aral' } });
  });

  it('uses the bbox centre of a Polygon', () => {
    const ring = [[11.59, 48.19], [11.61, 48.19], [11.61, 48.21], [11.59, 48.21], [11.59, 48.19]];
    const el = featureToEl({ id: 'w10', properties: { amenity: 'fuel' }, geometry: { type: 'Polygon', coordinates: [ring] } });
    expect(el).toMatchObject({ type: 'way', id: 10, osmId: 'w10' });
    expect(el!.lat).toBeCloseTo(48.2, 9);
    expect(el!.lon).toBeCloseTo(11.6, 9);
  });

  it('uses the first polygon of a MultiPolygon', () => {
    const a = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
    const b = [[10, 10], [12, 10], [12, 12], [10, 12], [10, 10]];
    const el = featureToEl({ id: 'w3', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[a], [b]] } });
    expect([el!.lat, el!.lon]).toEqual([1, 1]);
  });

  it('returns null for a missing id, non-finite coordinates or a LineString', () => {
    const point = { type: 'Point', coordinates: [11.55, 48.15] };
    expect(featureToEl({ properties: {}, geometry: point })).toBeNull();
    expect(featureToEl({ id: 'n2', properties: {}, geometry: { type: 'Point', coordinates: [NaN, 48.15] } })).toBeNull();
    expect(featureToEl({ id: 'n2', properties: {}, geometry: { type: 'LineString', coordinates: [[11.5, 48.1], [11.6, 48.2]] } })).toBeNull();
  });
});

describe('toSqlRow', () => {
  it('escapes quotes, strips control characters, writes items and a NULL shop', () => {
    const sql = toSqlRow({ osmId: 'n1', lat: 48.15, lng: 11.55, brand: "O'Neil\u0000\n", items: ['shop', 'cafe'] }, 'imp1');
    expect(sql).toBe("('n1',48.15000,11.55000,963,231,'O''Neil','{shop,cafe}',NULL,'imp1')");
  });

  it('writes a quoted shop name', () => {
    const sql = toSqlRow({ osmId: 'n2', lat: 48.15, lng: 11.55, brand: 'Aral', items: ['shop'], shop: "REWE To Go" }, 'imp1');
    expect(sql).toContain(",'Aral','{shop}','REWE To Go','imp1')");
  });
});

describe('chunkSql', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({
    osmId: `n${i + 1}`, lat: 48.15 + i * 1e-5, lng: 11.55, brand: 'Aral', items: ['cafe'] as const, shop: undefined,
  }));
  const rowsIn = (sql: string) => sql.split('\n(').length - 1;

  it('splits 3200 rows into chunks of at most 1500', () => {
    const chunks = chunkSql(many(3200), 'imp1');
    expect(chunks.map(rowsIn)).toEqual([1500, 1500, 200]);
  });

  it('a tiny byte limit forces more chunks, each under the limit', () => {
    const chunks = chunkSql(many(50), 'imp1', 1500, 1200);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThan(1200);
    expect(chunks.reduce((n, c) => n + rowsIn(c), 0)).toBe(50);
  });

  it('keeps one row per osmId, the last one', () => {
    const rows = [...many(2), { ...many(1)[0], brand: 'Shell' }];
    const chunks = chunkSql(rows, 'imp1');
    expect(chunks).toHaveLength(1);
    expect(rowsIn(chunks[0])).toBe(2);
    expect(chunks[0]).toContain("'Shell'");
  });

  it('every statement is a full upsert ending with a semicolon', () => {
    for (const c of chunkSql(many(3), 'imp1')) {
      expect(c.trimEnd().endsWith(';')).toBe(true);
      expect(c).toContain('on conflict (osm_id) do update set');
      expect(c.startsWith('insert into public.tanken_station_amenities')).toBe(true);
    }
  });
});

describe('fixture import', () => {
  const text = readFileSync(join(here, '..', 'fixtures', 'sample.geojsonseq'), 'utf8');
  const lines = text.split('\n').filter((l) => l.trim());
  const feats = lines.flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const els = feats.map(featureToEl).filter((e): e is OsmEl => e !== null);
  const fuel = els.filter((e) => e.tags?.amenity === 'fuel');
  const others = els.filter((e) => e.tags?.amenity !== 'fuel' && tagsToAmenities(e.tags).length > 0);
  const rows = buildAnchorRows(fuel, others);
  const byId = (id: string) => rows.find((r) => r.osmId === id);

  it('reads 5 fuel elements and skips the one malformed line', () => {
    expect(lines.length - feats.length).toBe(1);
    expect(fuel).toHaveLength(5);
  });

  it('produces the three expected anchors', () => {
    expect(rows.map((r) => r.osmId).sort()).toEqual(['n1', 'n7', 'w10']);
  });

  it('attaches the REWE To Go shop to the Aral station, and not the car wash 100 m away', () => {
    expect(byId('n1')).toMatchObject({ items: ['shop'], shop: 'REWE To Go' });
  });

  it('attaches toilets (on the polygon) and the cafe 20 m from its centre', () => {
    expect(byId('w10')!.items).toEqual(['cafe', 'toilets']);
  });

  it('gives the Cologne station its car wash and drops the stations with nothing nearby', () => {
    expect(byId('n7')!.items).toEqual(['carwash']);
    expect(byId('n5')).toBeUndefined();
    expect(byId('n8')).toBeUndefined();
  });
});

describe('finishSql', () => {
  it('deletes rows of other imports and upserts the meta row', () => {
    const sql = finishSql('imp1', 3);
    expect(sql).toContain("delete from public.tanken_station_amenities where import_id <> 'imp1';");
    expect(sql).toContain('insert into public.tanken_amenities_meta');
    expect(sql).toContain('(1, now(), \'Geofabrik germany-latest\', 3)');
    expect(sql).toContain('on conflict (id) do update set');
  });
});

describe('keepShop', () => {
  it('keeps convenience shops, drops neighbours and the brand itself', () => {
    expect(keepShop('REWE To Go', 'Aral')).toBe('REWE To Go');
    expect(keepShop('Aral Shop', 'Aral')).toBeNull();
    expect(keepShop("Paul's Trend Shop", 'Westfehling')).toBeNull();
    expect(keepShop('Duty Free Shop', 'F1 Gas')).toBeNull();
    expect(keepShop('REWE Getränkemarkt', '')).toBeNull();
    expect(keepShop('Bäckerei Schmidt', 'Avia')).toBe('Bäckerei Schmidt');
    expect(keepShop('Spar', 'Jet')).toBe('Spar');
    expect(keepShop('Friseur Ali', 'Aral')).toBeNull();
    expect(keepShop('Shell', 'Shell')).toBeNull();
    expect(keepShop(undefined, 'Shell')).toBeNull();
  });
});
