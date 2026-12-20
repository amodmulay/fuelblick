-- Migration 8: one global Tankerkönig budget for the whole app + a shared server-side price cache.
--
-- upstream_gate: a single row. take_upstream(gap) grants a token only if the last granted token is at least `gap`
-- seconds old, so ALL upstream calls (api/fuel.ts lists, prices, details and api/push-check.ts) together stay at
-- one per minute, however many users or cells. The conditional UPDATE locks the row, so concurrent callers can't
-- both win. Returns 0 when granted, else seconds until the next token.
--
-- fuel_cache: last upstream result per area (a_<lat>_<lng>, 0.25° cells) or station (s_<uuid>). Served while fresh,
-- and served stale when no token is free. wanted_at = last time a client asked, used to batch stale stations
-- into one prices.php call.

create table if not exists public.upstream_gate (
  id      int primary key check (id = 1),
  last_at timestamptz not null default 'epoch'
);
insert into public.upstream_gate (id) values (1) on conflict do nothing;
alter table public.upstream_gate enable row level security;
revoke all on public.upstream_gate from anon, authenticated;

create or replace function public.take_upstream(p_gap_s int)
returns int language plpgsql security definer set search_path = public as $$
declare w int;
begin
  update public.upstream_gate set last_at = clock_timestamp()
    where id = 1 and last_at <= clock_timestamp() - make_interval(secs => greatest(p_gap_s, 60));
  if found then return 0; end if;
  select greatest(1, ceil(extract(epoch from (last_at + make_interval(secs => greatest(p_gap_s, 60)) - clock_timestamp())))::int)
    into w from public.upstream_gate where id = 1;
  return coalesce(w, 60);
end $$;
revoke execute on function public.take_upstream(int) from public, anon, authenticated;
grant execute on function public.take_upstream(int) to service_role;

create table if not exists public.fuel_cache (
  key        text primary key,
  body       jsonb not null,
  fetched_at timestamptz not null,
  wanted_at  timestamptz not null default now()
);
create index if not exists fuel_cache_wanted on public.fuel_cache (wanted_at desc);
alter table public.fuel_cache enable row level security;
revoke all on public.fuel_cache from anon, authenticated;

select cron.schedule('tanken-purge-fuel-cache', '0 4 * * *',
  $$delete from public.fuel_cache where wanted_at < now() - interval '30 days'$$);
