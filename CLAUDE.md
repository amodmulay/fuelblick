# Fuelblick (Tanken)

Installable, offline-capable PWA for German fuel prices.

The preferred fuel station appears first, followed by nearby stations and a price trend chart.

Visual reference: Pāṭha PWA (github.com/amodmulay/patha).

## Stack & Design

- Vite, React, TypeScript, vite-plugin-pwa.
- No router or external state-management library.
- Matte e-ink visual style.
- No animations.
- Theme definitions: `src/styles/theme.css`.

Keep the implementation lightweight. Avoid unnecessary dependencies.

## Working Principles

- Be pragmatic and token-efficient.
- Prefer small, focused changes over unnecessary refactoring.
- Before implementing anything, inspect existing code and reuse existing components, utilities, patterns and abstractions where appropriate.
- Do not introduce duplicate functionality or new abstractions when an existing implementation can be extended.
- Don't introduce additional dependencies without a good reason.
- Avoid unnecessary tests and checks.
- Always run `npm run build` once after completing a change.
- Run targeted tests when changing business logic, API behaviour, caching, rate limiting or security-sensitive code.
- Follow existing project conventions.
- Codebase reading: start with `docs/CODEMAP.md` (which file does what, where to change what). Open only the files it points to, and use `Grep -n` plus `Read` with offset/limit on the big ones (`App.tsx`, `Admin.tsx`, `api.tsx`, `fuel.ts`, `theme.css`) instead of reading them whole. If the map seems wrong or outdated, read the code and fix the map.
- When you add, remove or rename a file or a public function, update `docs/CODEMAP.md` in the same change.
- When a change affects architecture, API contracts, security, caching or operational behaviour, update `docs/architecture.md` (and the matching CLAUDE.md section). Skip this for trivial UI changes.

Preferred model allocation:
- Opus: Complex architecture and reasoning.
- Sonnet: Planning, task decomposition and review.
- Haiku: Straightforward implementation.

## Architecture

### Backend

- `api/fuel.ts` is the only client-facing endpoint for Tankerkönig.
- Vercel Hobby allows 12 serverless functions: every `.ts` directly in `api/` counts (now 9). Tests and helpers go in `api/_lib/`.
- `api/suggest.ts`: address suggestions via LocationIQ (not Tankerkönig; key only in Vercel env `LOCATIONIQ_API_KEY`, Sensitive; per-client and app-wide limits, never log the typed text).
- `api/parking.ts`: car parks (OSM table `tanken_parking_places` + live free spaces from MobiData BW, openly licensed sources only; own limits, no Tankerkönig token). See `docs/parking.md`.
- `api/push-check.ts` and `api/hours-backfill.ts` (cron, one `detail.php` per run, only in quiet moments; fills and monthly refreshes opening hours) also make upstream requests.
- All upstream requests MUST obtain a token through `api/_lib/upstream.ts`.
- Global upstream rate limit: 1 request/minute, fail closed.
- Area requests use a 0.05° grid snap, 7 km search radius and shared 0.25°/25 km cache cells.
- Shared cache: Supabase `tanken_fuel_cache`.
- Serve stale cached data when no upstream token is available.

### Frontend

- `src/lib/api.tsx`: API access, types, local preferences/cache, price history, geocoding and formatting.
- `src/lib/config.ts`: API endpoint and client cache TTL (60 seconds).
- `src/App.tsx`: Home screen, preferred station, nearby stations, trend and settings.
- `src/components/Setup.tsx`: Three-step onboarding.
- `src/components/Chart.tsx`: Fixed-height price trend chart.

### Analytics & Administration

- `src/lib/analytics.ts`: Consent-gated analytics.
- `api/track.ts` and `api/_lib/`: Analytics ingestion.
- `supabase/migrations/`: Database migrations.
- `src/pages/Admin.tsx` and `src/pages/admin/`: Admin interface.
- `src/pages/Privacy.tsx`: Privacy information.
- Error log (migration 0009, shown in /admin section 9): `src/lib/errlog.ts` (`reportError`, global handlers) → `api/log-error.ts`
  (known areas only; keep `AREAS` in sync with `ErrorArea`); API functions call `logServerError` from `api/_lib/errlog.ts`.
  Never put typed text or coordinates in an error message. Module-load crashes can only be seen in the Vercel runtime logs.

Whenever adding a `track()` event, update BOTH the privacy documentation and the server-side ingest allowlist.

Migrations are currently applied manually through the Supabase SQL editor.

The database is shared with other projects: every table of this app MUST be named `tanken_*` (also its indexes; prefix new functions and cron jobs too).
Migrations 0001-0013 show the old names; 0014 renames them. Do not rename or drop `_require_admin()` / `is_admin()`: the idphoto project uses them.

### Archive

- `archive/ev-prices/`: EV charging prices (Electricity mode), removed 2026-12-27 because cars show them. Not built or deployed; see its README before reviving.

### Other

- `scripts/gen-icons.mjs`: Generates application icons during build.
- `docs/PLAN.md`: Product roadmap.

## Non-Negotiable Rules

### API Security

- NEVER expose the Tankerkönig API key.
- The key exists only in Vercel environment variable `TANKERKOENIG_API_KEY` (Sensitive).
- Never put it in source code, `VITE_*` variables, client bundles, logs, commits or chat.
- Never access `.env*` files. They are git-ignored and denied to Claude.

### Tankerkönig Rate Limiting

- The frontend MUST only communicate with our `/api/fuel` endpoint.
- Never call Tankerkönig directly from the browser.
- Every upstream request must use `takeToken()` from `api/_lib/upstream.ts`.
- Maintain the global limit of one upstream request per minute.
- Fail closed if no token is available.
- The only exception, approved by the owner: an area nobody has fetched yet and with no cached area within 40 km (a brand-new install) may take one call
  from a first-load reserve (`rate_hit` key `first-load`, 10 per hour app-wide, never past the per-IP limit). Before that, the nearest cached area is served.
  Tankerkönig's page says only "one request/minute" (scope unstated) and that abusive load can get the key deactivated, so do not widen this.
- Preserve grid snapping and shared caching.
- No per-user polling.
- Client refetches only when cached data is older than 60 seconds.

Do not weaken these protections to improve apparent responsiveness.

### Licensing & Attribution

Display the following attribution:

"Preise: Tankerkönig (MTS-K), CC BY 4.0"

- Location: `/about` (`src/pages/About.tsx`).
- Keep the About link in the home footer alongside Impressum and Privacy.
- Operator details: `src/lib/legal.ts`.

### PWA Caching

The service worker precaches the application shell only.

NEVER runtime-cache `/api` endpoints.

## Commands

```bash
npm install
npm run dev
npx vercel dev
npm run build
```

- `npm run dev`: Proxies API requests to production.
- `npx vercel dev`: Runs local Vercel functions; requires local environment configuration.
- `npm run build`: Production build verification.

## Deployment

- Hosting: Vercel project `tanken`.
- Production: https://tanken-plum.vercel.app
- Connected to GitHub (`amodmulay/fuelblick`): every push/merge to `main` deploys to production automatically; other branches get preview deployments.
  So `git push` to `main` IS a production deploy. Never run `vercel deploy --prod` and never push to `main` without the user's go-ahead.
- Supabase migrations are not part of the deploy; apply them manually (see Analytics & Administration) before pushing code that needs them.
- Only the `tanken` project may exist. A duplicate `fuelblick` project also builds every push; it should be deleted in the Vercel dashboard.

## Roadmap

See `docs/PLAN.md`.