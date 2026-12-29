# Tanken

Calm, matte, offline-capable PWA showing fuel prices near you. Pick a preferred station, see its price for your fuel (E5 / E10 / Diesel) in German pump style, nearby stations, and a 30-day price trend. Same stack and look as the Pāṭha reader: Vite, React, TypeScript, vite-plugin-pwa.

## Run / build

```
npm install
npm run dev        # local dev server
npm run build      # typecheck + production build in dist/
npm run icons      # regenerate public/icons (sharp)
```

## Deploy (Vercel)

Import the repo; `vercel.json` sets the Vite framework preset, `npm install`, `npm run build` and output `dist`. No environment variables are needed on the frontend.

## Behaviour notes

- Preferences (`tanken-prefs`) and the last API response (`tanken-cache`) live in localStorage. The cache is shown immediately; the API is only called when it is older than 60 s (also on `visibilitychange`).
- The service worker precaches the app shell only. API responses are never runtime-cached.
- Address suggestions while typing: `/api/suggest` (LocationIQ, key in the Vercel env var `LOCATIONIQ_API_KEY`), with Photon (komoot) called from the browser as a backup; the exact search falls back to Nominatim. Germany only.
- The API base URL is a single constant in `src/lib/config.ts`.

## Backend

The Vercel function `api/fuel.ts` proxies Tankerkönig with the key from the Vercel env var `TANKERKOENIG_API_KEY` (never shipped to the client). Rate rules are kept by Vercel's CDN cache: responses are cached 5 minutes, and the app only requests grid-snapped areas (~5 km cells) or single station ids, so all users share one upstream call per cell or station every 5 minutes. The 30-day trend is collected on each device from the prices it sees.

Price data: Tankerkönig (MTS-K), CC BY 4.0, https://creativecommons.tankerkoenig.de (attribution is on the About page, linked from the app footer).

## Analytics and admin dashboard

First-party and consent-based. No analytics SaaS. If the env vars below are missing, the app works exactly as before: no banner, no tracking, and `/api/track` discards everything.

- **Client** `src/lib/analytics.ts`: `track(name, props, contentId?)`. Off until the user taps **Allow** in the banner (or turns it on in settings). Without consent no ID is created. The queue lives in memory and localStorage (cap 500) and is sent in batches of up to 50 every 10 s, by `sendBeacon` when the page is hidden, and retried when back online. Clicks on elements with `data-track="name"` are recorded as `click {target}`. Typed text is never recorded: a place search sends only its length and whether something was found.
- **Ingest** `api/track.ts` (logic in `api/_lib/ingest.ts`): event-name allowlist, props ≤ 2 KB, ≤ 50 events per request, bot filter, a per-ID rate limit, geo from Vercel headers only (the IP is never read), a tiny UA parser, and `user_id` only when Supabase verifies the token. It writes with the service role key.
- **Database** `supabase/migrations/`: `0001` events and admins tables with RLS and no client policies, plus `is_admin()`. `0002` admin RPCs (overview, daily, top content, geo, devices, features, hours, retention, funnel). `0003` pg_cron job that deletes raw events after 13 months. `0004` minimum consent level (events without anon_id/session_id). `0014` renames every table to `tanken_*`, because the database is shared with other projects.
- **Dashboard** `/admin` (lazy-loaded) signs in with a Supabase magic link and shows "Not authorised" unless `is_admin()` is true.
- **Privacy** `/privacy` describes exactly what is collected.

### Setup

1. Create a Supabase project in an EU region.
2. In the SQL editor, run `supabase/migrations/0001_events.sql` to `0004_minimum_level.sql` in order. For 0003, enable pg_cron first under Database → Extensions if the `create extension` line is refused. For a new database, run all other migrations in order too: the code needs the `tanken_` table names from `0014`.
3. Under Authentication → URL configuration, set the Site URL to the production URL and add `https://<your-domain>/admin` to Redirect URLs.
4. In Vercel (project `tanken`), add these env vars for Production and Preview: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (mark it Sensitive), plus `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the public anon or publishable key). Then redeploy, because the `VITE_` values are baked in at build time.
5. Open `/admin`, sign in with your email, then make yourself an admin in the SQL editor:
   `insert into public.tanken_admins (user_id) select id from auth.users where email = '<you>';`
6. To exclude your own phone, sign in to `/admin` once on that device too. From then on its events carry your user id, and "Include my own events" is off by default.

## Tankerkönig budget

All upstream calls (`api/fuel.ts` and `api/push-check.ts`) share one global budget: at most **one Tankerkönig call per minute**
for the whole app (`take_upstream()` in `supabase/migrations/0008_upstream_gate.sql`, helper `api/_lib/upstream.ts`). Results are
kept in the `tanken_fuel_cache` table: fresh for 5 minutes, then served stale until a token is free. Areas are fetched as 0.25° cells
with a 25 km radius and cut to 7 km per request; station prices use `prices.php` (batched up to 10), `detail.php` only for new
stations or week-old opening hours. Needs Supabase configured; without it `/api/fuel` makes no upstream calls (fails closed).
Optional env `UPSTREAM_GAP_S` (seconds between calls, minimum and default 60).

## Price drop notifications

Settings has an On / No notifications toggle. `api/push.ts` stores the browser's push subscription (preferred station + fuel) in
`tanken_push_subs`; `api/push-check.ts` runs every minute (Supabase pg_cron) but calls Tankerkönig at most every `PUSH_CHECK_EVERY_MIN` minutes (default 10): **one** `prices.php` call for the 10 stations
checked longest ago, and pushes when a price falls below its baseline, up to the daily limit each user picks in Settings (1, 3, 5 or 10), with a minimum gap of `PUSH_MIN_GAP_MIN` minutes (default 150).

Setup:
1. `npx web-push generate-vapid-keys`, then in Vercel add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (Sensitive) and `CRON_SECRET` (any long random string, Sensitive). Optional: `VAPID_SUBJECT` (mailto: or https URL).
2. Enable pg_net under Database → Extensions, replace `<CRON_SECRET>` in `supabase/migrations/0007_push.sql` and run it in the SQL editor.
3. Test mode (temporary): set `PUSH_TEST_TOKEN` in Vercel, open the app once with `?pushtest=<token>` and turn notifications on (or off/on again). That subscription gets a push every minute showing the last stored price (no extra Tankerkönig calls). `?pushtest=off` ends it; unset the env var to disable test mode for everyone.

Tests: `npm test` (tracker batching and consent, endpoint validation, dashboard helpers).
