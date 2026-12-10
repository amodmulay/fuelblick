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

Import the repo; `vercel.json` sets the Vite framework preset, `npm ci`, `npm run build` and output `dist`. No environment variables are needed on the frontend.

## Behaviour notes

- Preferences (`tanken-prefs`) and the last API response (`tanken-cache`) live in localStorage. The cache is shown immediately; the API is only called when it is older than 60 s (also on `visibilitychange`).
- The service worker precaches the app shell only. API responses are never runtime-cached.
- Geocoding uses Nominatim (Germany only), called from the browser when the user searches.
- The API base URL is a single constant in `src/lib/config.ts`.

## Backend

The Supabase Edge Function `fuel` (in `supabase/`) proxies Tankerkönig. Rate limiting lives in that function. The Tankerkönig key is a Supabase secret, `TANKERKOENIG_API_KEY`; it is never shipped to the client.

Price data: Tankerkönig (MTS-K), CC BY 4.0, https://creativecommons.tankerkoenig.de (attribution is shown in the app footer).
