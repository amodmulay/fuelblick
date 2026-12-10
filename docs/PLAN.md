# Plan

## Done (v1)
- Onboarding: location (GPS or postcode/city), fuel type, preferred station.
- Home: preferred station price on top, nearest stations with prices, trend area at the bottom.
- Caching: 60 s on-device cache; 5 min shared CDN cache per ~5 km cell / station; key server-side only.
- Trend: collected on each device from prices it sees (starts empty).

## Next
- Shared price history (server-side store, e.g. Supabase or Vercel KV) so the trend graph is populated from day one.
- Manual refresh (respecting the 60 s rule), pull-to-refresh.
- Optional: price alerts, multiple favourite stations.
