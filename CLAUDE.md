# Tanken (repo: fuelblick)

Installable, offline-capable PWA showing German fuel prices: the user's preferred station on top, nearby stations below,
and a trend chart area at the bottom. Same stack, look and concept as the Pāṭha PWA (github.com/amodmulay/patha).

## Stack
Vite + React + TypeScript + vite-plugin-pwa. No router, no state library. Matte e-ink look, no animations (src/styles/theme.css).

## Layout
- `api/fuel.ts` — Vercel function, the only client-facing place that talks to Tankerkönig. `?lat=&lng=` (must be snapped to 0.05°) →
  stations in 7 km, cut from a shared 0.25°/25 km cell; `?id=<uuid>` → one station. Shared Supabase cache `fuel_cache`, served stale
  when no token is free. Every upstream call (also `api/push-check.ts`) needs a token from `api/_lib/upstream.ts`: max 1/min app-wide.
- `src/lib/api.tsx` — types, localStorage prefs/cache, fetch, on-device price history, Nominatim geocoding, price formatting.
- `src/lib/config.ts` — API path and client cache TTL (60 s).
- `src/App.tsx` — Home (hero card, nearby list, trend, settings sheet). `src/components/Setup.tsx` — 3-step onboarding.
- `src/components/Chart.tsx` — fixed-height trend area.
- Analytics: `src/lib/analytics.ts` (consent-gated tracker), `api/track.ts` + `api/_lib/` (ingest, Supabase service role),
  `supabase/migrations/` (applied by hand in the SQL editor), `src/pages/Admin.tsx` + `src/pages/admin/` (/admin), `src/pages/Privacy.tsx`.
  Keep the privacy page and the ingest allowlist in sync with every new `track()` call. `npm test` runs vitest. `scripts/gen-icons.mjs` — icons, generated at build time.

## Hard rules
- **Never expose the Tankerkönig key.** It lives only in the Vercel env var `TANKERKOENIG_API_KEY` (Sensitive). Never put it in
  code, `VITE_*` vars, the client bundle, logs, commits or chat. `.env*` files are git-ignored and denied to Claude.
- **Respect Tankerkönig rate rules regardless of user count.** The client must only call our `/api/fuel`, never Tankerkönig directly.
  Every upstream call must take a token (`takeToken()`, global 1 call/min, fails closed). Keep area requests grid-snapped and the caches.
  Don't add per-user polling; client refetches only when its cache is older than 60 s.
- Show the attribution "Preise: Tankerkönig (MTS-K), CC BY 4.0" (licence requirement). It lives on /about (src/pages/About.tsx),
  linked from the home footer next to Impressum and Privacy; keep that link. Operator details: src/lib/legal.ts.
- Service worker precaches the app shell only; never runtime-cache `/api`.

## Commands
`npm install`, `npm run dev` (proxies /api to production), `npx vercel dev` (local API, needs .env.local), `npm run build`.

## Deploy
Vercel project `tanken` (production: https://tanken-plum.vercel.app) is NOT connected to Git: deploy with `npx vercel@latest deploy`
(preview) or `--prod`. Analytics DB: Supabase project `tanken` (ref `xlhvkmxivwmlotwystyr`, eu-central-1); apply migrations with
`supabase db push --remote <pooler url>` (session pooler host `aws-0-eu-central-1`; DB password in `.env.local`).

## Working style (owner preference)
Be token-lean and pragmatic: no unnecessary checks or tests; run `npm run build` once to verify a change.

## Roadmap
See docs/PLAN.md.
