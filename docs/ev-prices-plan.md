# EV charging prices (branch `ev-prices`) - plan, not built yet

**Goal.** A second mode next to fuel: show charging prices (ct/kWh, AC/DC, ad-hoc) at nearby charge points, sorted cheapest first, with the same offline/PWA rules.

**Data (researched 2026-12-24, unverified against the live APIs).**
- AFIR (EU 2023/1804) makes operators publish static data and dynamic data (availability, ad-hoc price) to the national access point, the Mobilithek, as DATEX II; free charge points are exempt from the dynamic price duty.
- Mobilithek feeds need registration and per-offer subscriptions (some with a machine certificate), and each offer has its own licence: check it before use.
- MobiData BW republishes many AFIR feeds openly (OCPDB/OCPI, no registration). Coverage and licence still to confirm; may be regional.
- The Bundesnetzagentur Ladesaeulenregister has locations/power but no prices.

**Constraints (CLAUDE.md).** Frontend only talks to our own `/api/*`; the upstream key/certificate stays server-side (Vercel env, never `VITE_*`); every upstream call goes through a rate-limited, cached path (grid snap + shared cache in Supabase, no per-user polling); no runtime caching of `/api` in the service worker; attribution on `/about`; any `track()` event needs the privacy doc and ingest allowlist updated. The 1 req/min limit in `api/_lib/upstream.ts` belongs to Tankerkoenig, so EV needs its own budget.

**Proposed steps**
1. Decide the source (see questions); fetch one real sample and check licence, fields (price per kWh, per minute, blocking fee), freshness and Germany coverage.
2. Migration `0011`: `ev_cache` (or reuse `fuel_cache` keyed `ev:...`); apply manually.
3. `api/ev.ts` + `api/_lib/ev.ts`: snap to grid, read shared cache, refresh upstream within the budget, serve stale on failure.
4. Frontend: `src/lib/ev.ts` (types, 60 s+ client cache), a Fuel/Electricity switch in settings, station list reusing the Near card, price shown as ct/kWh.
5. About/Privacy text, error-log area, tests for the API, `npm run build`, preview on the branch.

**Open questions for the owner**
- Does "electricity prices at various locations" mean EV charging prices (assumed here) or household tariffs by postcode?
- Is registering on Mobilithek (account, subscription, possibly a certificate) acceptable, or should we start with the open MobiData BW feed only?
