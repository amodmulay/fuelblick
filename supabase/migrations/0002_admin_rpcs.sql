-- Migration 2: dashboard RPCs. Each is security definer, checks is_admin() first and returns JSON.
-- All take p_from / p_to (half-open range) and p_include_admins (default false).

-- ---------- internal helpers (not callable by clients) ----------
create or replace function public._require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not authorised' using errcode = '42501'; end if;
end $$;

-- Every anon id that has ever sent an event while signed in as an admin.
create or replace function public._admin_anon_ids() returns table (anon_id text)
language sql stable security definer set search_path = public as $$
  select distinct e.anon_id from public.events e join public.admins a on a.user_id = e.user_id;
$$;

create or replace function public._ev(p_from timestamptz, p_to timestamptz, p_inc boolean)
returns setof public.events
language sql stable security definer set search_path = public as $$
  select e.* from public.events e
  where e.ts >= p_from and e.ts < p_to
    and (p_inc or e.anon_id not in (select x.anon_id from public._admin_anon_ids() x));
$$;

-- First time each anonymous id was ever seen.
create or replace function public._first_seen(p_inc boolean) returns table (anon_id text, first_ts timestamptz)
language sql stable security definer set search_path = public as $$
  select e.anon_id, min(e.ts) from public.events e
  where p_inc or e.anon_id not in (select x.anon_id from public._admin_anon_ids() x)
  group by e.anon_id;
$$;

revoke execute on function public._require_admin() from public, anon, authenticated;
revoke execute on function public._admin_anon_ids() from public, anon, authenticated;
revoke execute on function public._ev(timestamptz, timestamptz, boolean) from public, anon, authenticated;
revoke execute on function public._first_seen(boolean) from public, anon, authenticated;

-- ---------- overview ----------
create or replace function public.admin_overview(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json; ndays numeric := greatest(1, ceil(extract(epoch from (p_to - p_from)) / 86400));
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins)),
  d as (select date_trunc('day', ts) d, count(distinct anon_id) u from e group by 1),
  s as (select session_id, min(ts) a, max(ts) b, count(*) n from e group by 1)
  select json_build_object(
    'users',              (select count(distinct anon_id) from e),
    'new_users',          (select count(*) from public._first_seen(p_include_admins) f where f.first_ts >= p_from and f.first_ts < p_to),
    'sessions',           (select count(*) from s),
    'events',             (select count(*) from e),
    'price_views',        (select count(*) from e where name = 'price_view'),
    'dau',                (select coalesce(sum(u), 0) from d) / ndays,
    'wau',                (select count(distinct anon_id) from public._ev(p_to - interval '7 days', p_to, p_include_admins)),
    'mau',                (select count(distinct anon_id) from public._ev(p_to - interval '30 days', p_to, p_include_admins)),
    'avg_session_min',    (select coalesce(avg(extract(epoch from (b - a))) / 60, 0) from s),
    'events_per_session', (select coalesce(avg(n), 0) from s)
  ) into r;
  return r;
end $$;

-- ---------- daily series ----------
create or replace function public.admin_daily(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins)),
  days as (select generate_series(date_trunc('day', p_from), date_trunc('day', p_to - interval '1 second'), interval '1 day') d),
  x as (select date_trunc('day', ts) d, count(distinct anon_id) users, count(distinct session_id) sessions,
          count(*) filter (where name = 'price_view') price_views from e group by 1),
  n as (select date_trunc('day', first_ts) d, count(*) c from public._first_seen(p_include_admins)
          where first_ts >= p_from and first_ts < p_to group by 1)
  select coalesce(json_agg(json_build_object('day', to_char(days.d, 'YYYY-MM-DD'),
    'users', coalesce(x.users, 0), 'sessions', coalesce(x.sessions, 0),
    'price_views', coalesce(x.price_views, 0), 'new_users', coalesce(n.c, 0)) order by days.d), '[]'::json)
  into r from days left join x on x.d = days.d left join n on n.d = days.d;
  return r;
end $$;

-- ---------- top content: stations ----------
create or replace function public.admin_top_content(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins) where content_id is not null)
  select coalesce(json_agg(t order by t.views desc, t.picks desc), '[]'::json) into r from (
    select content_id as id, max(props ->> 'label') as label,
           count(*) filter (where name = 'price_view') as views,
           count(distinct anon_id) filter (where name = 'price_view') as users,
           count(*) filter (where name = 'setup_station') as picks
    from e group by content_id
    order by 3 desc, 5 desc limit 25) t;
  return r;
end $$;

-- ---------- geo ----------
create or replace function public.admin_geo(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins))
  select json_build_object(
    'countries', (select coalesce(json_agg(x), '[]'::json) from (select coalesce(country, '?') k, count(distinct anon_id) users from e group by 1 order by 2 desc limit 15) x),
    'regions',   (select coalesce(json_agg(x), '[]'::json) from (select coalesce(country, '?') || '-' || coalesce(region, '?') k, count(distinct anon_id) users from e group by 1 order by 2 desc limit 15) x),
    'cities',    (select coalesce(json_agg(x), '[]'::json) from (select coalesce(city, '?') k, count(distinct anon_id) users from e group by 1 order by 2 desc limit 15) x)
  ) into r;
  return r;
end $$;

-- ---------- devices and fuel ----------
create or replace function public.admin_devices(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins))
  select json_build_object(
    'device',  (select coalesce(json_agg(x), '[]'::json) from (select coalesce(device, '?') k, count(distinct anon_id) users from e group by 1 order by 2 desc) x),
    'os',      (select coalesce(json_agg(x), '[]'::json) from (select coalesce(os, '?') k, count(distinct anon_id) users from e group by 1 order by 2 desc) x),
    'browser', (select coalesce(json_agg(x), '[]'::json) from (select coalesce(browser, '?') k, count(distinct anon_id) users from e group by 1 order by 2 desc) x),
    'fuel',    (select coalesce(json_agg(x), '[]'::json) from (select coalesce(props ->> 'fuel', '?') k, count(distinct anon_id) users from e where name = 'price_view' group by 1 order by 2 desc) x),
    'mode',    (select coalesce(json_agg(x), '[]'::json) from (select coalesce(props ->> 'mode', '?') k, count(distinct anon_id) users from e where name = 'app_open' group by 1 order by 2 desc) x)
  ) into r;
  return r;
end $$;

-- ---------- features ----------
create or replace function public.admin_features(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins))
  select json_build_object(
    'events', (select coalesce(json_agg(x), '[]'::json) from (select name k, count(*) events, count(distinct anon_id) users from e where name <> 'click' group by 1 order by 2 desc) x),
    'clicks', (select coalesce(json_agg(x), '[]'::json) from (select coalesce(props ->> 'target', '?') k, count(*) events, count(distinct anon_id) users from e where name = 'click' group by 1 order by 2 desc limit 30) x)
  ) into r;
  return r;
end $$;

-- ---------- hours: weekday (0 = Monday) x hour, in a given time zone ----------
create or replace function public.admin_hours(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false, p_tz text default 'UTC')
returns json language plpgsql stable security definer set search_path = public as $$
declare r json; tz text := case when exists (select 1 from pg_timezone_names where name = p_tz) then p_tz else 'UTC' end;
begin
  perform public._require_admin();
  select coalesce(json_agg(x), '[]'::json) into r from (
    select extract(isodow from ts at time zone tz)::int - 1 as dow, extract(hour from ts at time zone tz)::int as hour,
           count(*) as events, count(distinct anon_id) as users
    from public._ev(p_from, p_to, p_include_admins) group by 1, 2) x;
  return r;
end $$;

-- ---------- retention: weekly cohorts by first-seen week ----------
-- D1 = active the day after first visit, D7 = active on days 7-13, D30 = active on days 30-59.
-- eN = users old enough to be measured for DN (client turns rN/eN into a rate).
create or replace function public.admin_retention(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with c as (select f.anon_id, date_trunc('week', f.first_ts) wk, date_trunc('day', f.first_ts) fd
             from public._first_seen(p_include_admins) f where f.first_ts >= p_from and f.first_ts < p_to),
  act as (select distinct e.anon_id, date_trunc('day', e.ts) d from public.events e where e.anon_id in (select anon_id from c)),
  u as (select c.wk, c.fd,
          exists (select 1 from act a where a.anon_id = c.anon_id and a.d = c.fd + interval '1 day') r1,
          exists (select 1 from act a where a.anon_id = c.anon_id and a.d >= c.fd + interval '7 days' and a.d < c.fd + interval '14 days') r7,
          exists (select 1 from act a where a.anon_id = c.anon_id and a.d >= c.fd + interval '30 days' and a.d < c.fd + interval '60 days') r30
        from c)
  select coalesce(json_agg(t order by t.week), '[]'::json) into r from (
    select to_char(wk, 'YYYY-MM-DD') week, count(*) size,
      count(*) filter (where fd + interval '2 days' <= now()) e1,  count(*) filter (where r1) r1,
      count(*) filter (where fd + interval '14 days' <= now()) e7, count(*) filter (where r7) r7,
      count(*) filter (where fd + interval '60 days' <= now()) e30, count(*) filter (where r30) r30
    from u group by wk) t;
  return r;
end $$;

-- ---------- funnel: new users in range ----------
create or replace function public.admin_funnel(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with c as (select f.anon_id, f.first_ts from public._first_seen(p_include_admins) f where f.first_ts >= p_from and f.first_ts < p_to),
  s as (select c.anon_id,
          bool_or(e.name = 'setup_done') sd,
          bool_or(e.name = 'price_view') pv,
          bool_or(date_trunc('day', e.ts) > date_trunc('day', c.first_ts) and e.ts < c.first_ts + interval '7 days') ret
        from c join public.events e on e.anon_id = c.anon_id group by c.anon_id)
  select json_build_array(
    json_build_object('step', 'Opened app', 'users', count(*)),
    json_build_object('step', 'Finished setup', 'users', count(*) filter (where sd)),
    json_build_object('step', 'Saw a price', 'users', count(*) filter (where sd and pv)),
    json_build_object('step', 'Came back within 7 days', 'users', count(*) filter (where sd and pv and ret))
  ) into r from s;
  return r;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_overview(timestamptz,timestamptz,boolean)', 'admin_daily(timestamptz,timestamptz,boolean)',
    'admin_top_content(timestamptz,timestamptz,boolean)', 'admin_geo(timestamptz,timestamptz,boolean)',
    'admin_devices(timestamptz,timestamptz,boolean)', 'admin_features(timestamptz,timestamptz,boolean)',
    'admin_hours(timestamptz,timestamptz,boolean,text)', 'admin_retention(timestamptz,timestamptz,boolean)',
    'admin_funnel(timestamptz,timestamptz,boolean)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
