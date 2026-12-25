-- Migration 12: /admin "Tankerkönig API calls" gets short windows (1 / 7 / 20 minutes, 1 hour), the busiest minute and hour of the
-- last 24 h (the safety check on the 1-request-per-minute rule), the first-load reserve count, and an hourly series.
-- Backward compatible: all old keys stay; the page shows the new tiles only when they are present.
-- Apply by hand in the Supabase SQL editor (or ask Claude to apply it).

create or replace function public.admin_upstream()
returns json language plpgsql stable security definer set search_path = public as $$
declare r json; d0 timestamptz := date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
begin
  perform public._require_admin();
  with c as (select * from public.upstream_calls where ts >= d0 - interval '29 days')
  select json_build_object(
    'today',  (select count(*) from c where ts >= d0),
    'd7',     (select count(*) from c where ts >= d0 - interval '6 days'),
    'd30',    (select count(*) from c),
    'failed30', (select count(*) from c where not ok),
    'list30',   (select count(*) from c where kind = 'list'),
    'detail30', (select count(*) from c where kind = 'detail'),
    'reserve30', (select count(*) from c where kind = 'reserve'),
    'm1',  (select count(*) from c where ts >= now() - interval '1 minute'),
    'm7',  (select count(*) from c where ts >= now() - interval '7 minutes'),
    'm20', (select count(*) from c where ts >= now() - interval '20 minutes'),
    'h1',  (select count(*) from c where ts >= now() - interval '1 hour'),
    'peakMin24', (select coalesce(max(n), 0) from (select count(*) n from c where ts >= now() - interval '24 hours' group by date_trunc('minute', ts)) x),
    'peakHour24', (select coalesce(max(n), 0) from (select count(*) n from c where ts >= now() - interval '24 hours' group by date_trunc('hour', ts)) x),
    'daily', (select coalesce(json_agg(json_build_object('day', to_char(g.d, 'YYYY-MM-DD'), 'calls', coalesce(x.n, 0)) order by g.d), '[]'::json)
              from generate_series((d0 - interval '29 days') at time zone 'Europe/Berlin', d0 at time zone 'Europe/Berlin', interval '1 day') g(d)
              left join (select date_trunc('day', ts at time zone 'Europe/Berlin') d, count(*) n from c group by 1) x on x.d = g.d),
    'hourly', (select coalesce(json_agg(json_build_object('hour', to_char(g.h at time zone 'Europe/Berlin', 'DD.MM. HH24:00'), 'calls', coalesce(x.n, 0)) order by g.h), '[]'::json)
               from generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') g(h)
               left join (select date_trunc('hour', ts) h, count(*) n from c where ts >= now() - interval '24 hours' group by 1) x on x.h = g.h)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_upstream() from public, anon;
grant execute on function public.admin_upstream() to authenticated;
