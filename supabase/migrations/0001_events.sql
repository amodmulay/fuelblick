-- Migration 1: events + admins tables, RLS with no client policies, admin check.
-- Only the /api/track function writes events (service role). Clients read nothing directly.

create table if not exists public.events (
  id          bigint generated always as identity primary key,
  ts          timestamptz not null,
  received_at timestamptz not null default now(),
  name        text not null,
  anon_id     text not null,
  session_id  text not null,
  user_id     uuid,
  content_id  text,
  props       jsonb not null default '{}'::jsonb,
  path        text,
  country     text,
  region      text,
  city        text,
  device      text,
  os          text,
  browser     text
);
create index if not exists events_ts_idx         on public.events (ts);
create index if not exists events_name_ts_idx    on public.events (name, ts);
create index if not exists events_anon_ts_idx    on public.events (anon_id, ts);
create index if not exists events_content_idx    on public.events (content_id) where content_id is not null;
create index if not exists events_user_idx       on public.events (user_id) where user_id is not null;

create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.events enable row level security;
alter table public.admins enable row level security;
-- No policies on purpose: anon/authenticated can neither read nor write. Service role bypasses RLS.
revoke all on public.events from anon, authenticated;
revoke all on public.admins from anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- After signing in to /admin once, make yourself an admin (run in the SQL editor):
--   insert into public.admins (user_id) select id from auth.users where email = '<your email>';
