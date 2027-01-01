# Tanken architecture

**Does the front end call Tankerkönig directly?** No. The app in the browser only ever calls our own backend,
`/api/fuel`, a Vercel serverless function (`api/fuel.ts`). That function is the only code that knows the Tankerkönig
API key (a Vercel environment variable) and the only code that calls Tankerkönig. Vercel's CDN caches each answer for
5 minutes, so many users in the same area share one upstream call. The only external services the browser calls
directly are Photon (suggestions while typing an address) and OpenStreetMap Nominatim (the exact search), during setup.
Preferences and the trend history are kept on the phone in `localStorage`. The only server-side database is Supabase. It
holds the shared price cache (`tanken_fuel_cache`), the Tankerkönig call log and gate, per-client rate limits, push
subscriptions, the error log, station amenities and the analytics events.

`/api/amenities` reads OSM-derived rows from `tanken_station_amenities`; no upstream call.

`/api/parking` joins OSM car parks from `tanken_parking_places` with live free spaces from MobiData BW (`docs/parking.md`). It never calls
Tankerkönig. Limits: 0.05° grid, 5 min CDN cache (1 min when one half failed), 30 upstream calls/min app-wide, 30 requests/5 min per client.

`/api/suggest` asks LocationIQ for address suggestions (free plan: 2 requests/s, 60/min, 5000/day). Limits: 60 requests/5 min per client,
50/min app-wide, one call per clock second app-wide (waits up to about 1 s, then answers 429 and the browser uses Photon), 1 h CDN cache.

![Overview](architecture.svg)

## 1. Overview

```mermaid
flowchart TB
  subgraph Device["User's phone (browser / installed PWA)"]
    SW["Service worker<br/>precaches app shell only"]
    UI["React app<br/>App.tsx, Setup.tsx, Chart.tsx"]
    LIB["src/lib/api.tsx<br/>fetch + cache"]
    AN["src/lib/analytics.ts<br/>consent-gated tracker"]
    LS[("localStorage<br/>prefs, price cache, hours,<br/>trend history, consent, event queue")]
    UI --> LIB --> LS
    UI --> AN --> LS
  end

  subgraph Vercel["Vercel project 'tanken'"]
    STATIC["Static files (dist/)"]
    CDN{{"Vercel CDN<br/>caches /api/fuel 5 min"}}
    FUEL["api/fuel.ts"]
    TRACK["api/track.ts<br/>+ api/_lib/ingest.ts"]
    ENV[/"Env vars (server only)<br/>TANKERKOENIG_API_KEY<br/>SUPABASE_SERVICE_ROLE_KEY"/]
  end

  TK["Tankerkönig API<br/>(MTS-K prices)"]
  NOM["Nominatim<br/>(OpenStreetMap geocoding)"]
  SB[("Supabase Postgres<br/>tanken_fuel_cache, tanken_events, tanken_upstream_calls, tanken_push_subs, amenities, errors")]
  ADMIN["/admin page<br/>(supabase-js, signed-in admin)"]

  SW -. serves shell .-> UI
  STATIC -. first load / updates .-> SW
  LIB -- "GET /api/fuel?lat&lng or ?id" --> CDN
  CDN -- "cache miss" --> FUEL
  FUEL -- "list.php / detail.php + key" --> TK
  FUEL -. "count call" .-> SB
  ENV -.-> FUEL
  ENV -.-> TRACK
  LIB -- "address search (setup only)" --> NOM
  AN -- "POST /api/track (batched)" --> TRACK
  TRACK -- "insert rows (service role)" --> SB
  ADMIN -- "rpc admin_* (anon key + login)" --> SB
```

## 2. Price request flow and caching layers

```mermaid
sequenceDiagram
  participant App as React app
  participant LS as localStorage
  participant CDN as Vercel CDN
  participant Fn as api/fuel.ts
  participant TK as Tankerkönig

  App->>LS: read tanken-cache (shown instantly)
  alt cache younger than 60 s
    App-->>App: use it, no network
  else older or refresh
    App->>CDN: GET /api/fuel?lat=48.15&lng=11.60 (snapped to 0.05°)
    App->>CDN: GET /api/fuel?id=<preferred station>
    alt CDN copy younger than 5 min
      CDN-->>App: cached JSON
    else miss
      CDN->>Fn: forward
      Fn->>TK: list.php (7 km) / detail.php, with API key
      TK-->>Fn: prices
      Fn-->>CDN: JSON, CDN-Cache-Control s-maxage=300
      CDN-->>App: JSON
    end
    App->>LS: save tanken-cache, append to tanken-history if price changed
  end
```

| Layer | Where | Lifetime | What it protects |
|---|---|---|---|
| Client cache | `localStorage` `tanken-cache` (`src/lib/config.ts`) | 60 s | Avoids refetching on every open/focus |
| Opening hours | `localStorage` `tanken-hours` | 1 day | Hours rarely change |
| CDN cache | Vercel edge, `CDN-Cache-Control: s-maxage=300` | 5 min | Tankerkönig sees at most one call per grid cell or station per 5 min |
| Service worker | Workbox precache (`vite.config.ts`) | until next deploy | App shell only; `/api` is never cached by it |

Grid snapping (0.05°, about 5 km) is what makes the CDN cache shared: everyone in the same cell sends the identical
URL. `api/fuel.ts` rejects unsnapped coordinates with HTTP 400.

## 3. Where data lives

| Data | Location | Notes |
|---|---|---|
| Tankerkönig API key | Vercel env var `TANKERKOENIG_API_KEY` (Sensitive) | Server only; never in code, client bundle or `VITE_*` |
| Supabase service role key | Vercel env `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Used by `api/track.ts` and `api/fuel.ts` only |
| Supabase anon key | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Public by design; used by `/admin`, guarded by RLS + `is_admin()` |
| Preferences (station, location, fuel) | `localStorage` `tanken-prefs` | Device only |
| Last price response | `localStorage` `tanken-cache` | Device only |
| Price trend history | `localStorage` `tanken-history` | Device only, a point per price change, last 500 per station |
| Opening hours | `localStorage` `tanken-hours` | Device only, 1 day |
| Analytics consent, ids, queue | `localStorage` `tanken-consent`, `tanken-aid`, `tanken-sid`, `tanken-q` | Ids and queue only at "full" consent |
| Analytics events | Supabase table `tanken_events` | Purged after 13 months (pg_cron) |
| Admin allowlist | Supabase table `tanken_admins` | Checked by `is_admin()` |
| Tankerkönig call counter | Supabase table `tanken_upstream_calls` | One row per real upstream call, purged after 13 months |

No fuel prices are stored on a server; Tankerkönig is the source of truth and the CDN only holds 5-minute copies.

## 4. Analytics and admin

```mermaid
flowchart LR
  A["track() in the app"] -->|consent 'min' or 'full'| Q["queue (localStorage at full)"]
  Q -->|"POST /api/track"| T["api/track.ts<br/>allowlist, rate limit"]
  T -->|service role| E[("tanken_events")]
  F["api/fuel.ts"] -->|on upstream call| U[("tanken_upstream_calls")]
  AD["/admin (Admin.tsx)"] -->|"Supabase login"| AUTH["Supabase Auth"]
  AD -->|"rpc is_admin, admin_* "| E
  AD -->|"rpc admin_upstream"| U
```

Migrations live in `supabase/migrations/` and are applied by hand in the Supabase SQL editor.

The database is shared with other projects, so every table of this app starts with `tanken_`. Migrations 0001 to 0013 still show the
old names; 0014 renames them (leaving views under the old names until 0015). Functions keep their names: another project (idphoto)
uses `_require_admin()`, so `tanken_admins` also decides who may read its stats.

## 5. Build and deploy

```mermaid
flowchart LR
  Dev["Code on GitHub<br/>amodmulay/fuelblick"] -->|"merge to main, or npx vercel deploy --prod"| Build["Vercel build<br/>npm run build (Vite + PWA + icons)"]
  Build --> Static["dist/ static files + sw.js"]
  Build --> Fns["api/*.ts serverless functions"]
  Static & Fns --> Prod["https://tanken-plum.vercel.app"]
  Prod -->|"new sw.js, autoUpdate"| Phones["Installed PWAs update on next open"]
```

Local development: `npm run dev` serves the front end and proxies `/api` to the deployed backend, so the key never
needs to be on a laptop; `npx vercel dev` runs the functions locally with `.env.local`.
