-- Migration 6: per-client rate limit for /api/fuel (fixed window). api/fuel.ts calls rate_hit() with an HMAC of the
-- client IP (never the raw IP) before each upstream Tankerkönig call. Returns 0 if allowed, else seconds until the window resets.

create table if not exists public.rate_limits (
  key          text primary key,
  window_start timestamptz not null,
  n            int not null
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

create or replace function public.rate_hit(p_key text, p_limit int, p_window_s int)
returns int language plpgsql security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_s) * p_window_s);
  c int;
begin
  insert into public.rate_limits as r (key, window_start, n) values (p_key, w, 1)
  on conflict (key) do update
    set n = case when r.window_start = w then r.n + 1 else 1 end, window_start = w
  returning r.n into c;
  if c <= p_limit then return 0; end if;
  return greatest(1, ceil(extract(epoch from (w + make_interval(secs => p_window_s) - now())))::int);
end $$;
revoke execute on function public.rate_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_hit(text, int, int) to service_role;

select cron.schedule('tanken-purge-rate-limits', '*/15 * * * *',
  $$delete from public.rate_limits where window_start < now() - interval '1 hour'$$);
