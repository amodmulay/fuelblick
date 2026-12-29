// Pure helpers for scripts/import-parking.mjs: OSM parking elements -> CSV rows for tanken_parking_import (migration 0013). No I/O.
import { cellOf } from '../../api/_lib/amenities.ts';

const r5 = (v) => Math.round(v * 1e5) / 1e5;
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined; };

const PUBLIC = new Set(['yes', 'public', 'permissive', 'destination']);
const NOT_PUBLIC_NAME = /kunden|mitarbeiter|personal|anwohner|bewohner|privat|fahrradpark|fahrradgarage/i;
const MIN_SPACES = 20, MIN_AREA_M2 = 500; // about 25 m² per space, driving lanes included

/** "2.1", "2,10 m" -> 210 (cm). Anything unclear -> undefined. */
export function heightCm(s) {
  const m = /^\s*(\d)(?:[.,](\d{1,2}))?\s*m?\s*$/.exec(s ?? '');
  return m ? int(Number(`${m[1]}.${m[2] ?? 0}`) * 100, 150, 600) : undefined;
}

/**
 * A public off-street car park worth listing, or null. Garages and park-and-ride always count; an open lot needs 20 spaces, or
 * about that much area when its size is not tagged. Private, customer-only and roadside parking is left out.
 * `e` is an element from featureToEl plus `area` in m² (ringArea).
 */
export function osmPlace(e) {
  const t = e.tags;
  if (t.amenity !== 'parking' || (t.access && !PUBLIC.has(t.access)) || NOT_PUBLIC_NAME.test(t.name ?? '')) return null;
  const p = t.parking ?? 'surface';
  const kind = p === 'underground' ? 'underground' : p === 'multi-storey' || p === 'rooftop' ? 'garage' : p === 'surface' ? 'surface' : null;
  if (!kind) return null;
  const cap = int(t.capacity, 1, 30000), pr = !!t.park_ride && t.park_ride !== 'no';
  if (kind === 'surface' && !pr && !(cap != null ? cap >= MIN_SPACES : (e.area ?? 0) >= MIN_AREA_M2)) return null;
  return {
    id: e.osmId, lat: r5(e.lat), lng: r5(e.lon), name: (t.name ?? '').trim().slice(0, 60), kind, pr, cap,
    fee: t.fee === 'yes' ? true : t.fee === 'no' ? false : undefined, height: heightCm(t.maxheight),
  };
}

export const CSV_HEAD = 'osm_id,lat,lng,cell_lat,cell_lng,name,kind,pr,cap,fee,height';
const q = (s) => `"${s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/"/g, '""')}"`;
export const csvRow = (p) =>
  [p.id, p.lat, p.lng, cellOf(p.lat), cellOf(p.lng), q(p.name), p.kind, p.pr, p.cap ?? '', p.fee ?? '', p.height ?? ''].join(',');

/** Swaps an uploaded parking.csv (tanken_parking_import) into tanken_parking_places in one transaction; refuses an incomplete upload. */
export function parkingFinishSql(count) {
  if (!Number.isInteger(count) || count <= 0) throw new Error('row count must be a positive integer');
  return `do $$ begin
  if (select count(*) from public.tanken_parking_import) <> ${count} then raise exception 'tanken_parking_import does not hold ${count} rows: empty it and upload parking.csv again'; end if;
  delete from public.tanken_parking_places;
  insert into public.tanken_parking_places (osm_id,lat,lng,cell_lat,cell_lng,name,kind,pr,cap,fee,height)
    select osm_id, lat::float8, lng::float8, cell_lat::int, cell_lng::int, coalesce(name,''), kind, pr::boolean,
           nullif(cap,'')::int, nullif(fee,'')::boolean, nullif(height,'')::int from public.tanken_parking_import;
  delete from public.tanken_parking_import;
end $$;`;
}
