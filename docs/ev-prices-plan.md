# EV charging prices (branch `ev-prices`)

**Status (2026-12-24): first version built on this branch, not merged.** Source: open MobiData BW OCPDB (no key, no registration), answered the first open question in favour of EV charging prices. See "Built" at the end.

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

## Built (first version)
- `api/ev.ts` + `api/_lib/ev.ts`: `/api/ev?lat&lng` (0.05 grid, Germany only). One locations call (4 km, `limit=499`) plus tariffs per source from `/ocpi/3.0/tariffs`, joined on the tariff `original_id`. CDN cache 15 min, tariffs memoised 1 h per warm function. No Supabase table and no migration. Fails with 502 (not cached) and a server error-log entry.
- Sources: only those with an open licence in `/v1/sources` (CC0, CC BY 4.0). eulektro and midorion state none and are excluded.
- Prices: gross, per kWh (a range when plugs differ), per minute and per session only when unrestricted. Net prices get their VAT rate, or 19 %.
- App: "Electricity" as a fifth option in Settings > Fuel type (own device setting `tanken-mode`, so fuel prefs, push and analytics are untouched); list of charging sites within 5 km, cheapest first, with AC/DC, kW and free plugs. About and Privacy updated; `api:ev` error area added.
- Measured (Berlin centre, 2026-12-24): 336 sites, 285 with a price, 58 KB, about 6.5 s on a cold call.

## Known gaps
- MobiData BW limits bulk requests (limit >= 500 or any offset) to about one a minute, so tariffs are read with `limit=499`. Eco-Movement has about 800 tariffs and is read in three sort orders; some sites may show no price.
- Dense areas can exceed 499 sites within 4 km and are then truncated.
- Only ad-hoc prices: contract/roaming tariffs are not shown. Prices are what the operator published, not live.
- No Mobilithek registration needed for this; revisit if coverage is not enough.
