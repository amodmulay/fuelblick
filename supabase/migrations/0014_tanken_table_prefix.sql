-- Migration 14: every table of this app gets the prefix tanken_, because other projects share this database.
-- Run this BEFORE deploying the code that uses the new names. The old names stay as views, so the code that is live keeps
-- working until the deploy; 0015 removes those views afterwards.
--
-- All or nothing, no data is copied. Safe to run twice. RLS, grants, indexes and the admins foreign key move with the tables.
-- Function names stay the same: idphoto_stats() of another project calls _require_admin(), and the live app calls the rest.
-- The push-check and hours-backfill crons do not name a table and are not touched (no CRON_SECRET needed here).

do $mig$
declare
  tables constant text[] := array['events', 'admins', 'upstream_calls', 'rate_limits', 'push_subs', 'upstream_gate', 'fuel_cache',
    'app_errors', 'station_amenities', 'amenities_meta', 'parking_places', 'parking_import'];
  old_ref constant text := '\mpublic\.(' || array_to_string(tables, '|') || ')\M';
  t text;
  r record;
begin
  -- Give up instead of making the live app queue behind us; just run it again if this triggers.
  perform set_config('lock_timeout', '5s', true);

  -- 1. Tables, with their indexes and id sequences (those names are shared by the whole schema too).
  foreach t in array tables loop
    if to_regclass('public.tanken_' || t) is null then
      execute format('alter table public.%I rename to %I', t, 'tanken_' || t);
    end if;
    for r in
      select c.relname, c.relkind from pg_class c
      where c.oid in (select indexrelid from pg_index where indrelid = to_regclass('public.tanken_' || t)
                      union all
                      select objid from pg_depend where refobjid = to_regclass('public.tanken_' || t)
                        and classid = 'pg_class'::regclass and deptype in ('a', 'i'))
        and c.relkind in ('i', 'S') and c.relname not like 'tanken\_%'
    loop
      execute format('alter %s public.%I rename to %I', case r.relkind when 'i' then 'index' else 'sequence' end,
        r.relname, 'tanken_' || r.relname);
    end loop;
  end loop;

  -- 2. Functions: same definition, new table names. "create or replace" keeps their grants.
  for r in
    select pg_get_functiondef(p.oid) as def from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosrc ~ old_ref
  loop
    execute regexp_replace(r.def, old_ref, 'public.tanken_\1', 'g');
  end loop;

  -- 3. Nightly purge crons: same name and schedule, new table names.
  for r in select jobname, schedule, command from cron.job where jobname like 'tanken-purge-%' and command ~ old_ref loop
    perform cron.schedule(r.jobname, r.schedule, regexp_replace(r.command, old_ref, 'public.tanken_\1', 'g'));
  end loop;

  -- 4. Old names as views for the code that is still live. Server only, like the tables.
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then
      execute format('create view public.%I with (security_invoker = true) as select * from public.%I', t, 'tanken_' || t);
      execute format('revoke all on public.%I from public, anon, authenticated', t);
      execute format('grant select, insert, update, delete on public.%I to service_role', t);
    end if;
  end loop;
end $mig$;

notify pgrst, 'reload schema';

-- Check: 12 rows, each with new_table = true.
select t as old_name, to_regclass('public.tanken_' || t) is not null as new_table
from unnest(array['events', 'admins', 'upstream_calls', 'rate_limits', 'push_subs', 'upstream_gate', 'fuel_cache',
  'app_errors', 'station_amenities', 'amenities_meta', 'parking_places', 'parking_import']) t;
