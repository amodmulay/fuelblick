-- Migration 9: error log. One row per distinct error (fingerprint), with a counter, so a failing cron or a crash loop
-- is one row with a big count instead of thousands of rows. Written only by the server (service role): api/log-error.ts
-- for errors reported by the app, api/_lib/errlog.ts for errors in the API functions themselves. Read in /admin.
-- No IP, no coordinates, no user ID, no typed text: message and stack are cleaned (query strings stripped) before they arrive.

create table if not exists public.app_errors (
  fingerprint text primary key,
  source      text not null check (source in ('client', 'server')),
  area        text not null,                 -- where it happened, e.g. 'window.onerror', 'react', 'api/push-check'
  message     text not null,
  stack       text,
  count       bigint not null default 1,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  last_path   text,                          -- page path of the latest occurrence (client)
  last_build  text,                          -- app version (git sha) of the latest occurrence (client)
  last_device text,
  last_os     text,
  last_browser text
);
create index if not exists app_errors_last_seen_idx on public.app_errors (last_seen desc);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from anon, authenticated;

-- Insert, or count one more occurrence of a known error. Service role only.
create or replace function public.log_app_error(
  p_fp text, p_source text, p_area text, p_message text, p_stack text,
  p_path text, p_build text, p_device text, p_os text, p_browser text)
returns void language plpgsql security definer set search_path = public as $$
begin
  -- Hard cap on distinct errors: a flood of made-up messages can't grow the table without limit (known errors still count up).
  if not exists (select 1 from public.app_errors where fingerprint = p_fp)
     and (select count(*) from public.app_errors) >= 2000 then
    return;
  end if;
  insert into public.app_errors as e (fingerprint, source, area, message, stack, last_path, last_build, last_device, last_os, last_browser)
  values (p_fp, p_source, p_area, p_message, p_stack, p_path, p_build, p_device, p_os, p_browser)
  on conflict (fingerprint) do update set
    count = e.count + 1, last_seen = now(), stack = coalesce(excluded.stack, e.stack),
    last_path = excluded.last_path, last_build = excluded.last_build,
    last_device = excluded.last_device, last_os = excluded.last_os, last_browser = excluded.last_browser;
end $$;
revoke execute on function public.log_app_error(text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.log_app_error(text, text, text, text, text, text, text, text, text, text) to service_role;

-- Admin: totals plus the 100 most recent distinct errors.
create or replace function public.admin_errors()
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  perform public._require_admin();
  select json_build_object(
    'distinct', (select count(*) from public.app_errors),
    'day',      (select count(*) from public.app_errors where last_seen >= now() - interval '24 hours'),
    'client',   (select count(*) from public.app_errors where source = 'client'),
    'server',   (select count(*) from public.app_errors where source = 'server'),
    'total',    (select coalesce(sum(count), 0) from public.app_errors),
    'rows',     (select coalesce(json_agg(x), '[]'::json) from (
                   select source, area, message, stack, count, first_seen, last_seen, last_path, last_build, last_device, last_os, last_browser
                   from public.app_errors order by last_seen desc limit 100) x)
  ) into r;
  return r;
end $$;
revoke execute on function public.admin_errors() from public, anon;
grant execute on function public.admin_errors() to authenticated;

-- Admin: empty the log (e.g. after fixing something, to see only new errors).
create or replace function public.admin_clear_errors()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  delete from public.app_errors where true;
end $$;
revoke execute on function public.admin_clear_errors() from public, anon;
grant execute on function public.admin_clear_errors() to authenticated;

select cron.schedule('tanken-purge-errors', '30 3 * * *',
  $$delete from public.app_errors where last_seen < now() - interval '90 days'$$);
