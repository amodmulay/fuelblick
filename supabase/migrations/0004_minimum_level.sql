-- Migration 4: "Minimum" consent level. Those events carry no anon_id and no session_id (nothing is stored on the
-- device). They count towards views, content, hours and devices-by-events, but never towards users or sessions.

alter table public.events alter column anon_id drop not null;
alter table public.events alter column session_id drop not null;

-- NOT IN against a NULL anon_id would drop every minimum event; keep them unless they are an admin's.
create or replace function public._ev(p_from timestamptz, p_to timestamptz, p_inc boolean)
returns setof public.events
language sql stable security definer set search_path = public as $$
  select e.* from public.events e
  where e.ts >= p_from and e.ts < p_to
    and (p_inc or e.anon_id is null
         or e.anon_id not in (select x.anon_id from public._admin_anon_ids() x where x.anon_id is not null));
$$;

create or replace function public._first_seen(p_inc boolean) returns table (anon_id text, first_ts timestamptz)
language sql stable security definer set search_path = public as $$
  select e.anon_id, min(e.ts) from public.events e
  where e.anon_id is not null
    and (p_inc or e.anon_id not in (select x.anon_id from public._admin_anon_ids() x where x.anon_id is not null))
  group by e.anon_id;
$$;
revoke execute on function public._ev(timestamptz, timestamptz, boolean) from public, anon, authenticated;
revoke execute on function public._first_seen(boolean) from public, anon, authenticated;

create or replace function public.admin_overview(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json; ndays numeric := greatest(1, ceil(extract(epoch from (p_to - p_from)) / 86400));
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins)),
  d as (select date_trunc('day', ts) d, count(distinct anon_id) u from e group by 1),
  s as (select session_id, min(ts) a, max(ts) b, count(*) n from e where session_id is not null group by 1)
  select json_build_object(
    'users',              (select count(distinct anon_id) from e),
    'new_users',          (select count(*) from public._first_seen(p_include_admins) f where f.first_ts >= p_from and f.first_ts < p_to),
    'sessions',           (select count(*) from s),
    'events',             (select count(*) from e),
    'price_views',        (select count(*) from e where name = 'price_view'),
    'min_opens',          (select count(*) from e where anon_id is null and name = 'app_open'),
    'full_opens',         (select count(*) from e where anon_id is not null and name = 'app_open'),
    'min_price_views',    (select count(*) from e where anon_id is null and name = 'price_view'),
    'dau',                (select coalesce(sum(u), 0) from d) / ndays,
    'wau',                (select count(distinct anon_id) from public._ev(p_to - interval '7 days', p_to, p_include_admins)),
    'mau',                (select count(distinct anon_id) from public._ev(p_to - interval '30 days', p_to, p_include_admins)),
    'avg_session_min',    (select coalesce(avg(extract(epoch from (b - a))) / 60, 0) from s),
    'events_per_session', (select coalesce(avg(n), 0) from s)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_overview(timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.admin_overview(timestamptz, timestamptz, boolean) to authenticated;
