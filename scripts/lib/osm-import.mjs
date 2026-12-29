// Pure helpers for scripts/import-amenities.mjs: GeoJSON features (osmium export) -> OSM elements -> SQL statements.
// No I/O. Anchor logic lives in api/_lib/amenities.ts (buildAnchorRows), shared with the API tests.
import { cellOf } from '../../api/_lib/amenities.ts';

const HEAD = 'insert into public.tanken_station_amenities (osm_id,lat,lng,cell_lat,cell_lng,brand,items,shop,import_id) values\n';
const TAIL = '\non conflict (osm_id) do update set lat=excluded.lat, lng=excluded.lng, cell_lat=excluded.cell_lat, cell_lng=excluded.cell_lng,'
  + ' brand=excluded.brand, items=excluded.items, shop=excluded.shop, import_id=excluded.import_id, updated_at=now();';

/** Strip NUL/control characters and double single quotes, for a SQL string literal. */
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, '').replace(/'/g, "''");

/** Bounding-box centre [lon, lat] of a linear ring. */
function bboxCentre(ring) {
  if (!Array.isArray(ring) || !ring.length) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of ring) {
    if (!Array.isArray(p)) return null;
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

/**
 * GeoJSON Feature with id 'n<digits>', 'w<digits>' or 'a<digits>' (osmium --add-unique-id=type_id) -> element for buildAnchorRows.
 * osmium numbers areas itself: 'a' + 2 × way id, or 'a' + 2 × relation id + 1. They become 'w…' / 'r…' here.
 * Points as they are; polygons by the bbox centre of their first ring. Returns null for anything else.
 */
export function featureToEl(f) {
  const m = typeof f?.id === 'string' ? /^([nwa])(\d+)$/.exec(f.id) : null;
  if (!m) return null;
  const n = Number(m[2]), type = m[1] === 'n' ? 'node' : m[1] === 'a' && n % 2 ? 'relation' : 'way';
  const id = m[1] === 'a' ? Math.floor(n / 2) : n;
  const g = f.geometry;
  let c = null;
  if (g?.type === 'Point') c = g.coordinates;
  else if (g?.type === 'Polygon') c = bboxCentre(g.coordinates?.[0]);
  else if (g?.type === 'MultiPolygon') c = bboxCentre(g.coordinates?.[0]?.[0]);
  if (!Array.isArray(c)) return null;
  const lon = c[0], lat = c[1];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { type, id, osmId: `${type[0]}${id}`, lat, lon, tags: f.properties ?? {} };
}

/** Area in m² of a polygon's outer ring (the first one of a multipolygon); 0 for a point. */
export function ringArea(g) {
  const ring = g?.type === 'Polygon' ? g.coordinates?.[0] : g?.type === 'MultiPolygon' ? g.coordinates?.[0]?.[0] : null;
  if (!Array.isArray(ring) || ring.length < 4) return 0;
  const [x0, y0] = ring[0], ky = 111_195, kx = ky * Math.cos((y0 * Math.PI) / 180);
  let a = 0;
  for (let i = 1; i < ring.length; i++) a += (ring[i - 1][0] - x0) * (ring[i][1] - y0) - (ring[i][0] - x0) * (ring[i - 1][1] - y0);
  return Math.abs(a / 2) * kx * ky;
}

/** Shop names worth showing: known convenience/food chains at a station (generic '... Shop' names are dropped). Anything else within 60 m is a neighbour (hairdresser, car dealer, ...). */
const SHOP_OK = /rewe|edeka|\bspar\b|nahkauf|\bnetto\b|\bpenny\b|kiosk|bistro|backshop|bäckerei|snack ?& ?shop/i;
const SHOP_NO = /getränke/i;
export function keepShop(shop, brand) {
  if (!shop) return null;
  const s = String(shop).trim(), b = String(brand ?? '').trim().toLowerCase();
  if (!SHOP_OK.test(s) || SHOP_NO.test(s) || (b && s.toLowerCase() === b)) return null;
  return s;
}

/** One VALUES tuple for tanken_station_amenities. items come from AmenityKey (fixed tokens); shop null when empty. */
export function toSqlRow(a, importId) {
  if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) throw new Error('non-finite coordinates');
  const kept = keepShop(a.shop, a.brand);
  const shop = kept ? `'${clean(kept)}'` : 'NULL';
  return `('${clean(a.osmId)}',${a.lat.toFixed(5)},${a.lng.toFixed(5)},${cellOf(a.lat)},${cellOf(a.lng)},`
    + `'${clean(a.brand ?? '')}','{${(a.items ?? []).map(clean).join(',')}}',${shop},'${clean(importId)}')`;
}

/**
 * Full upsert statements, one per chunk, each at most maxRows rows and maxBytes characters (unless one row alone is bigger).
 * Rows are de-duplicated by osmId first (last one wins).
 */
export function chunkSql(rows, importId, maxRows = 1500, maxBytes = 1_400_000) {
  const uniq = new Map();
  for (const r of rows) uniq.set(r.osmId, r);
  const out = [];
  let cur = [], bytes = HEAD.length + TAIL.length;
  const flush = () => {
    if (cur.length) out.push(HEAD + cur.join(',\n') + TAIL);
    cur = [];
    bytes = HEAD.length + TAIL.length;
  };
  for (const r of uniq.values()) {
    const v = toSqlRow(r, importId);
    if (cur.length && (cur.length >= maxRows || bytes + 2 + v.length > maxBytes)) flush();
    bytes += (cur.length ? 2 : 0) + v.length;
    cur.push(v);
  }
  flush();
  return out;
}

/** Last file of an import: drop rows of older imports, then record the import in tanken_amenities_meta (read by api/amenities.ts). */
export function finishSql(importId, count) {
  if (!Number.isInteger(count) || count < 0) throw new Error('row count must be a non-negative integer');
  return `delete from public.tanken_station_amenities where import_id <> '${clean(importId)}';\n`
    + `insert into public.tanken_amenities_meta (id,imported_at,source,row_count) values (1, now(), 'Geofabrik germany-latest', ${count})`
    + ' on conflict (id) do update set imported_at=now(), source=excluded.source, row_count=excluded.row_count;';
}
