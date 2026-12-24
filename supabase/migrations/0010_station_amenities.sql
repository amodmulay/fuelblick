-- Migration 10: OSM amenities per fuel station (bulk import from a Geofabrik extract, ODbL). Read only by api/amenities.ts (service role).
-- Filled by scripts/import-amenities.mjs (SQL files in data/sql/, see docs/amenities.md). Idempotent.

create table if not exists public.station_amenities (
  osm_id text primary key, lat double precision not null, lng double precision not null,
  cell_lat integer not null, cell_lng integer not null, brand text not null default '',
  items text[] not null, shop text, import_id text not null, updated_at timestamptz not null default now());
create index if not exists station_amenities_cell_idx on public.station_amenities (cell_lat, cell_lng);
create table if not exists public.amenities_meta (
  id int primary key default 1 check (id = 1), imported_at timestamptz not null, source text not null, row_count int not null);
alter table public.station_amenities enable row level security;
alter table public.amenities_meta enable row level security;
revoke all on public.station_amenities from anon, authenticated;
revoke all on public.amenities_meta from anon, authenticated;

-- Old per-cell Overpass results (fuel_cache keys o_<lat>_<lng>) are no longer read. api/fuel.ts uses other key prefixes.
delete from public.fuel_cache where key like 'o\_%';
