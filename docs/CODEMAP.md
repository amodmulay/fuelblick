# Code map

Read this instead of exploring the repo. It says which file does what, so open only the file you need, and use `Grep -n <name>` plus `Read offset/limit` for big files (App.tsx, Admin.tsx, api.tsx, fuel.ts, theme.css). Line numbers are not listed on purpose: they drift. Names are stable.
Keep it current: when you add, remove or move a file or a public function, change its line here. Rules and constraints are in `CLAUDE.md`; the why is in `docs/architecture.md`.

## Request flow

Browser → our `/api/*` only (never Tankerkönig) → Supabase `fuel_cache` (5 min fresh) → Tankerkönig, only with a token from `takeToken()` (1 call/min app-wide). Electricity: browser → `/api/ev` → MobiData BW (no key, no token). Parking: browser → `/api/parking` → Supabase `parking_places` + MobiData BW ParkAPI (no key, no token). Amenities: browser → `/api/amenities` → Supabase `station_amenities` (no upstream).

## Frontend (`src/`)

| File | What it does | Look here for |
|---|---|---|
| `main.tsx` | Entry. Service worker registration, path → page (`/admin`, `/privacy`, `/impressum`, `/about` lazy; `/` = Splash + App) | adding a page |
| `App.tsx` | `App` (consent gate → Setup → Home), `Home` (all state: prefs, cache, mode, fill, EV pref, refresh), `Hero` (preferred station), `Near` (list row, opening hours on tap), `Delta` (▲▼), `SettingsButton` (the settings sheet: fuel/electricity, fill size, theme, notifications, stats level, clear data, change location) | home screen, settings sheet |
| `components/Setup.tsx` | 3-step onboarding and "change location or station"; `locationOnly` (electricity mode), `onPrivacy` (back to consent); address suggestions while typing | onboarding |
| `components/Electric.tsx` | Electricity mode: `Electric` (loads sites), `Hero` (preferred charging site), `Near` (row, tap → make preferred) | EV screen |
| `components/Parking.tsx` | Parking screen (opened by "Find parking" on home, independent of stations): destination search, list, `Row` (tap → Google Maps directions) | parking screen |
| `components/Consent.tsx` | Privacy dialog (Maximum/Minimum), `chooseLevel`, `needsConsent` | consent |
| `components/InstallPrompt.tsx` | Bottom install card, `installed` / `install_later` counts | install |
| `components/Chart.tsx` | Fixed-height price trend (from local history) | chart |
| `components/MapLink.tsx` | `MapLink` (address that opens driving directions), `mapsUrl` (Apple Maps on Apple devices, Google Maps elsewhere) | navigation links |
| `components/AmenityTags.tsx`, `Kiesel.tsx`, `Loading.tsx`, `Splash.tsx`, `ErrorBoundary.tsx` | small UI pieces (amenity icons + chain chip, mascot, spinner, splash overlay, error boundary) | |
| `lib/api.tsx` | Types (`Station`, `Prefs`, `Fuel`…), prefs/cache (localStorage), `fetchStations` (+ `RateLimited`, `ServiceDown`), opening hours (`fetchHours` 30-day cache, `useHours`, `HoursBody`, `OpeningHours`), price history, `geocode` (Nominatim) and `suggest` (/api/suggest, Photon as backup) + `useSuggestions`, `fetchCell` (per-cell device cache, used by EV and parking), `Price` (pump style 1,79⁹), `ago`, `address`, `stationLabel`, `dist`, `snap`, `km`, `read` | data layer |
| `lib/ev.ts` | Mode (`loadMode/saveMode`), preferred charging site (`loadEvPref/saveEvPref`), `fetchEv` (15 min device cache), `rank`, `kwhText`, `extraText` | EV data |
| `lib/parking.ts` | `fetchParking` (5 min device cache), `nearest`, `facts`, `isLive` (30 min), `navUrl` | parking data |
| `lib/fill.ts` | Fill-up size (default 50 L / 30 kWh), `eur` | totals |
| `lib/config.ts` | `API_URL`, `EV_URL`, `AMENITIES_URL`, `PARKING_URL`, `CACHE_TTL_MS` (60 s), `NOMINATIM_URL`, `SUGGEST_URL`, `PHOTON_URL` | endpoints |
| `lib/analytics.ts` | Consent-gated tracker: `track`, `tracker`, `MIN_EVENTS`, `startAnalytics`, click tracking via `data-track` | adding an event |
| `lib/push.ts` | Price-drop notifications (`enablePush`, `disablePush`, `syncPush`, per-day choice) | notifications |
| `lib/amenities.ts` | `fetchAmenities`, `tagsFor`, `matchStation` | amenities |
| `lib/errlog.ts` | `reportError`, `ErrorArea`, global handlers | error log |
| `lib/reset.ts` | `clearAllData`, `confirmClear` (wipes all `tanken*` localStorage) | start from scratch |
| `lib/theme.ts`, `updater.ts`, `legal.ts` | theme (light/dark/e-ink), SW update check, operator details | |
| `pages/Admin.tsx` | `/admin` dashboard (Supabase auth + admin RPCs): `Dashboard` sections 1 Audience, 2 Engagement, 3 Stations, 4 When, 5 Where/what, 6 Features used (install + electricity tiles), 7 Retention/funnel, 8 `Upstream` (Tankerkönig calls), 9 `Errors`, 10 `Summary`; range picker | dashboard |
| `pages/admin/format.ts`, `charts.tsx` | Types, number/range helpers, CSV, `LineChart`, `Bars`, `Heatmap` | dashboard helpers |
| `pages/About.tsx`, `Privacy.tsx`, `Impressum.tsx` | Attribution (Tankerkönig, MobiData, OSM, Photon), privacy text, legal | legal text |
| `styles/theme.css`, `admin.css` | All styling; theme variables | CSS |

## Backend (`api/`, Vercel functions)

Every `.ts` file directly in `api/` is a serverless function, and the Hobby plan allows 12 (now 10). Put tests and helpers in `api/_lib/`, never next to the endpoints, or the deploy fails (`exceeded_serverless_functions_per_deployment`).

| File | What it does |
|---|---|
| `fuel.ts` | The only client endpoint for Tankerkönig. `area()` (list.php per 0.25° cell, nearest-cached-area fallback, first-load reserve), `one()` (single station: detail.php first time, prices.php batches after), per-IP limit, CDN headers |
| `push-check.ts` | Cron (1/min): price-drop check via prices.php, uses a token |
| `hours-backfill.ts` | Cron (5 min): fills opening hours, idle-only, uses a token |
| `push.ts` | Subscribe/unsubscribe push (no upstream) |
| `ev.ts` | `/api/ev` charging sites + tariffs from MobiData BW (CDN 15 min) |
| `amenities.ts` | `/api/amenities` from Supabase |
| `parking.ts` | `/api/parking` car parks: `parking_near` RPC + live free spaces, per-client and app-wide limits, CDN 5 min |
| `suggest.ts` | `/api/suggest?q=` address suggestions from LocationIQ (key `LOCATIONIQ_API_KEY`), per-client + app-wide limits, 1 h CDN cache |
| `track.ts` | Analytics ingest (`_lib/ingest.ts`: `EVENT_NAMES`, `MIN_EVENTS`, `COUNT_ONLY`, `handleTrack`) |
| `log-error.ts` | Client error reports (`AREAS` must match `ErrorArea`) |
| `_lib/upstream.ts` | `takeToken()` (global 1/min), `logCall()` |
| `_lib/station.ts` | Station shape, `HOURS_MAX_S` (30 d), `hoursStale` |
| `_lib/sb.ts` | Supabase REST helper (service role) |
| `_lib/ratelimit.ts` | `clientWait` (per-IP, hashed), `globalWait` on `rate_hit` |
| `_lib/errlog.ts` | `logServerError`, `clean`, `recordError` |
| `_lib/ev.ts` | OCPDB `SOURCES`, `costOf`, `toSite` |
| `_lib/parking.ts` | ParkAPI sites → places (`livePlace`), licence filter (`openSources`), `mergePlaces` |
| `_lib/amenities.ts` | OSM → anchors mapping (pure; also used by `scripts/`) |
| `_lib/ua.ts` | UA parser, bot filter |

## Supabase (`supabase/migrations/`, applied by hand)

0001 `events` · 0002 admin RPCs (`admin_overview/daily/top_content/geo/devices/features/hours/retention/funnel`, `is_admin`) · 0003 purge cron · 0004 minimum level · 0005 `upstream_calls` + `admin_upstream` · 0006 `rate_limits` + `rate_hit` · 0007 `push_subs` + push cron · 0008 `upstream_gate` + `take_upstream` · 0009 `app_errors` + `admin_errors` · 0010 `station_amenities` · 0011 hours-backfill cron + `admin_top_content` address · 0012 `admin_upstream` short windows · 0013 `parking_places`, `parking_import`, `parking_near`. Also `fuel_cache` (keys `a_<lat>_<lng>` areas, `s_<id>` stations).
Cron jobs: `tanken-push-check` (1 min), `tanken-hours-backfill` (5 min), purges (nightly, rate limits 15 min).

## Device storage (localStorage)

`tanken-prefs`, `tanken-cache`, `tanken-history`, `tanken-hours`, `tanken-mode`, `tanken-ev-pref`, `tanken-ev`, `tanken-fill`, `tanken-theme`, `tanken-consent`, `tanken-aid`, `tanken-sid`, `tanken-q`, `tanken-amen`, `tanken-parking`, `tanken.push`, `tanken.pushPerDay`, `tanken-admin-range-h`. All `tanken*` are removed by `clearAllData`.

## Where do I change…?

| Task | Open |
|---|---|
| What the home screen shows | `App.tsx` (`Home`, `Hero`, `Near`) |
| A setting | `App.tsx` `SettingsButton` + its storage helper in `lib/` |
| Electricity screen | `components/Electric.tsx`, `lib/ev.ts`, `api/ev.ts`, `api/_lib/ev.ts` |
| Rate limiting / caching | `api/fuel.ts`, `api/_lib/upstream.ts` (+ CLAUDE.md rules) |
| A new `track()` event | `lib/analytics.ts`, `api/_lib/ingest.ts` `EVENT_NAMES`, `pages/Privacy.tsx`, `api/_lib/ingest.test.ts` |
| A new dashboard figure | migration (RPC) + `pages/Admin.tsx` + `pages/admin/format.ts` type |
| A new error area | `lib/errlog.ts` `ErrorArea` + `api/log-error.ts` `AREAS` |
| Colours/spacing | `styles/theme.css` |
| Legal/attribution text | `pages/About.tsx`, `Privacy.tsx`, `lib/legal.ts` |
| Parking screen, filter, live sources | `components/Parking.tsx`, `lib/parking.ts`, `api/_lib/parking.ts`, `scripts/lib/osm-parking.mjs`, `docs/parking.md` |
| Amenities data | `docs/workflows/amenities-refresh.md`, `scripts/` |

## Tests

`api/_lib/*.test.ts` (fuel gate/fallback, suggest, ingest, ev, parking, amenities and its route, errlog, hours backfill), `src/lib/analytics.test.ts`, `src/pages/admin/format.test.ts`, `scripts/lib/osm-import.test.ts`, `scripts/lib/osm-parking.test.ts`. Run `npx vitest run`.
