-- Migration 13: public car parks from OpenStreetMap (bulk import from a Geofabrik extract, ODbL). Read only by api/parking.ts
-- (service role). Filled with scripts/import-parking.mjs: a CSV into parking_import, then parking_finish.sql (docs/parking.md). Idempotent.

create table if not exists public.parking_places (
  osm_id text primary key, lat double precision not null, lng double precision not null,
  cell_lat integer not null, cell_lng integer not null, name text not null default '',
  kind text not null check (kind in ('garage', 'underground', 'surface')),
  pr boolean not null default false, cap integer, fee boolean, height integer);
create index if not exists parking_places_cell_idx on public.parking_places (cell_lat, cell_lng);

-- Landing table for the CSV upload: text only, so empty fields never fail the upload. Emptied by the finish step.
create table if not exists public.parking_import (
  osm_id text, lat text, lng text, cell_lat text, cell_lng text, name text, kind text, pr text, cap text, fee text, height text);

alter table public.parking_places enable row level security;
alter table public.parking_import enable row level security;
revoke all on public.parking_places, public.parking_import from anon, authenticated;

-- The 800 nearest car parks in the 0.05° cells around a grid point (5.5 km north/south, about 7 km east/west).
create or replace function public.parking_near(p_lat double precision, p_lng double precision)
returns table (osm_id text, lat double precision, lng double precision, name text, kind text, pr boolean, cap integer, fee boolean, height integer)
language sql stable set search_path = public as $$
  select p.osm_id, p.lat, p.lng, p.name, p.kind, p.pr, p.cap, p.fee, p.height
  from public.parking_places p
  where p.cell_lat between round(p_lat * 20)::int - 1 and round(p_lat * 20)::int
    and p.cell_lng between round(p_lng * 20)::int - 2 and round(p_lng * 20)::int + 1
  order by (p.lat - p_lat) ^ 2 + ((p.lng - p_lng) * cos(radians(p_lat))) ^ 2
  limit 800
$$;
revoke all on function public.parking_near(double precision, double precision) from public, anon, authenticated;
grant execute on function public.parking_near(double precision, double precision) to service_role;
