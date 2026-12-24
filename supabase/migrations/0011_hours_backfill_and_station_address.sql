-- Migration 11: (1) cron for api/hours-backfill.ts, (2) the address of each station in the /admin "Stations" table.
-- Apply by hand in the Supabase SQL editor, AFTER the code that has api/hours-backfill.ts is deployed (the cron calls it).
-- BEFORE PASTING, replace <CRON_SECRET> with the value of the Vercel env var CRON_SECRET (same value as migration 0007).

-- (1) Every 5 minutes. The endpoint itself decides whether it may call Tankerkönig (quiet moment, global budget, one call a run).
create extension if not exists pg_net;
select cron.schedule('tanken-hours-backfill', '*/5 * * * *', $$
  select net.http_get(
    url := 'https://tanken-plum.vercel.app/api/hours-backfill',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
    timeout_milliseconds := 20000)
$$);

-- (2) admin_top_content now also returns `address` (street, number, post code, place) from the cached station data
-- (fuel_cache s_<id>, else the cached area list a_*). null when the station is not in the cache. Public station data only.
create or replace function public.admin_top_content(p_from timestamptz, p_to timestamptz, p_include_admins boolean default false)
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  with e as (select * from public._ev(p_from, p_to, p_include_admins) where content_id is not null),
  top as (
    select content_id as id, max(props ->> 'label') as label,
           count(*) filter (where name = 'price_view') as views,
           count(distinct anon_id) filter (where name = 'price_view') as users,
           count(*) filter (where name = 'setup_station') as picks
    from e group by content_id
    order by 3 desc, 5 desc limit 25),
  st as (
    select t.id, coalesce(
      (select c.body from public.fuel_cache c where c.key = 's_' || t.id),
      (select s from public.fuel_cache c,
         jsonb_array_elements(case when jsonb_typeof(c.body) = 'array' then c.body else '[]'::jsonb end) s
       where c.key like 'a\_%' and s ->> 'id' = t.id limit 1)) as b
    from top t)
  select coalesce(json_agg(json_build_object(
    'id', t.id, 'label', t.label, 'views', t.views, 'users', t.users, 'picks', t.picks,
    'address', nullif(btrim(regexp_replace(concat(st.b ->> 'street', ' ', st.b ->> 'house_number', ', ', st.b ->> 'post_code', ' ', st.b ->> 'place'), '\s+', ' ', 'g'), ' ,'), ''))
    order by t.views desc, t.picks desc), '[]'::json) into r
  from top t join st on st.id = t.id;
  return r;
end $$;
