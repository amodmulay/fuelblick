-- Migration 5: count real Tankerkönig calls. api/fuel.ts inserts one row each time it actually calls upstream
-- (CDN cache hits never reach the function, so they are not counted). No coordinates or keys are stored.

create table if not exists public.upstream_calls (
  id   bigint generated always as identity primary key,
  ts   timestamptz not null default now(),
  kind text not null,          -- 'list' (area) or 'detail' (one station)
  ok   boolean not null
);
create index if not exists upstream_calls_ts_idx on public.upstream_calls (ts);
alter table public.upstream_calls enable row level security;
revoke all on public.upstream_calls from anon, authenticated;

-- Today / last 7 / last 30 days (days in Europe/Berlin), split by kind and failures, plus a 30-day daily series.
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
    'daily', (select coalesce(json_agg(json_build_object('day', to_char(g.d, 'YYYY-MM-DD'), 'calls', coalesce(x.n, 0)) order by g.d), '[]'::json)
              from generate_series((d0 - interval '29 days') at time zone 'Europe/Berlin', d0 at time zone 'Europe/Berlin', interval '1 day') g(d)
              left join (select date_trunc('day', ts at time zone 'Europe/Berlin') d, count(*) n from c group by 1) x on x.d = g.d)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_upstream() from public, anon;
grant execute on function public.admin_upstream() to authenticated;

select cron.schedule('tanken-purge-upstream', '20 3 * * *',
  $$delete from public.upstream_calls where ts < now() - interval '13 months'$$);
