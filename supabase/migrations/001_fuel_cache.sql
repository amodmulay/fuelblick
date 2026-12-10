-- Shared price cache. Only the edge function (service role) touches these tables; RLS with no policies blocks clients.
create table public.fuel_stations (
  id text primary key, name text, brand text, street text, house_number text,
  post_code text, place text, lat double precision not null, lng double precision not null,
  e5 numeric(5,3), e10 numeric(5,3), diesel numeric(5,3), is_open boolean,
  price_at timestamptz not null default now()
);
create index fuel_stations_geo on public.fuel_stations (lat, lng);
create table public.fuel_cells (cell text primary key, fetched_at timestamptz not null);
create table public.fuel_history (
  station_id text not null references public.fuel_stations(id) on delete cascade,
  ts timestamptz not null default now(),
  e5 numeric(5,3), e10 numeric(5,3), diesel numeric(5,3),
  primary key (station_id, ts)
);
create table public.fuel_api_calls (ts timestamptz primary key default clock_timestamp());
alter table public.fuel_stations enable row level security;
alter table public.fuel_cells enable row level security;
alter table public.fuel_history enable row level security;
alter table public.fuel_api_calls enable row level security;

-- True only for the first caller after a cache key goes stale, and only while the global
-- guard (max 20 upstream calls per minute across all users) allows it.
create or replace function public.fuel_claim(p_key text, p_ttl_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if (select count(*) from fuel_api_calls where ts > now() - interval '1 minute') >= 20 then return false; end if;
  insert into fuel_cells as c (cell, fetched_at) values (p_key, now())
  on conflict (cell) do update set fetched_at = now()
    where c.fetched_at < now() - make_interval(secs => p_ttl_seconds)
  returning true into ok;
  if ok then
    insert into fuel_api_calls default values;
    delete from fuel_api_calls where ts < now() - interval '1 hour';
  end if;
  return coalesce(ok, false);
end $$;
revoke all on function public.fuel_claim(text, int) from public, anon, authenticated;
