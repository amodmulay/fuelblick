-- Migration 3: delete raw events older than 13 months, nightly at 03:15 UTC.
-- pg_cron must be enabled (Dashboard > Database > Extensions > pg_cron) or created here.
create extension if not exists pg_cron;
select cron.schedule('tanken-purge-events', '15 3 * * *',
  $$delete from public.events where ts < now() - interval '13 months'$$);
