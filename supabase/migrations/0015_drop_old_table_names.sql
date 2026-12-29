-- Migration 15: remove the old table names (views left by 0014). Run only AFTER the code using tanken_* is live in production
-- and works. After this, going back to an older deployment no longer works. Deletes no data: "drop view" refuses a real table.
drop view if exists public.events, public.admins, public.upstream_calls, public.rate_limits, public.push_subs, public.upstream_gate,
  public.fuel_cache, public.app_errors, public.station_amenities, public.amenities_meta, public.parking_places, public.parking_import;
notify pgrst, 'reload schema';
