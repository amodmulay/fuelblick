-- Migration 7: price-drop push notifications. api/push.ts stores one row per browser push subscription;
-- api/push-check.ts (run every minute by the cron below) checks prices and sends Web Push.
-- No location, IP or account is stored: only the push endpoint (from the browser's push service), the preferred station id and fuel.

create table if not exists public.push_subs (
  endpoint      text primary key,
  p256dh        text not null,
  auth          text not null,
  station_id    uuid not null,
  station_name  text not null default '',
  fuel          text not null check (fuel in ('e5', 'e10', 'diesel')),
  test          boolean not null default false,   -- test mode: push on every check, no limits (see PUSH_TEST_TOKEN)
  per_day       int not null default 3 check (per_day between 1 and 24),  -- user's daily limit (Settings)
  day           text,                             -- Europe/Berlin date of day_count
  day_count     int not null default 0,           -- pushes sent on `day`
  price         numeric,                          -- last price from the real check (test pushes reuse it)
  baseline      numeric,                          -- price a drop is measured against (raised when the price goes up)
  checked_at    timestamptz,
  notified_at   timestamptz,
  seen_at       timestamptz not null default now()   -- last time the app re-sent this subscription
);
create index if not exists push_subs_station_idx on public.push_subs (station_id);
create index if not exists push_subs_checked_idx on public.push_subs (checked_at nulls first);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon, authenticated;

-- Cron: call the checker every minute. Only test pushes (from stored prices) go out every minute; the real Tankerkönig
-- check runs at most every PUSH_CHECK_EVERY_MIN (default 10) minutes, enforced in api/push-check.ts. Needs pg_net. BEFORE PASTING, replace <CRON_SECRET> with the value of the
-- Vercel env var CRON_SECRET (any long random string you set there).
create extension if not exists pg_net;
select cron.schedule('tanken-push-check', '* * * * *', $$
  select net.http_get(
    url := 'https://tanken-plum.vercel.app/api/push-check',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'),
    timeout_milliseconds := 20000)
$$);

-- Drop subscriptions nobody has refreshed for 90 days (the app re-sends its subscription on every open).
select cron.schedule('tanken-purge-push', '40 3 * * *',
  $$delete from public.push_subs where seen_at < now() - interval '90 days'$$);
