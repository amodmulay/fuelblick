# Parking

**Architecture.** "Find parking" on the home screen opens its own screen, independent of fuel stations: car parks around the user or a typed
destination, nearest first. Tapping one opens driving directions in Google Maps. Data comes from `/api/parking`, which joins:
- `parking_places` (Supabase, migration 0013): public car parks from OpenStreetMap, imported from the Geofabrik extract of Germany.
- MobiData BW ParkAPI: live free spaces, no key. Shown for 30 minutes after the operator's timestamp, then hidden.

Either half can fail and the other is still served. The two datasets are stored apart and joined per answer.

**What is listed** (`scripts/lib/osm-parking.mjs`): garages, park and ride, and open lots with 20 or more spaces (or 500 m² when the size is not tagged).
Private, customer-only and roadside parking is left out.

**Licences.** OSM is ODbL. ParkAPI sources are used only when they state an open licence in `/sources` (`openSources`). Many state none, among them
Stuttgart's car parks and PBW, although the dataset page says dl-de/by-2-0. Once MobiData BW confirms a source, add its uid to `CONFIRMED` in `api/_lib/parking.ts`.

**First load, and refresh every few months**
1. Once: run `supabase/migrations/0013_parking_places.sql` in the Supabase SQL editor.
2. `npm run parking:extract` (needs Docker; reuses `data/germany-latest.osm.pbf`, about 4.6 GB on first download. Delete that file to refresh).
3. `npm run parking:build` prints the row count and writes `data/parking/parking.csv` and `parking_finish.sql`.
4. Supabase > Table Editor > `parking_import` > Insert > Import data from CSV: upload `parking.csv`.
5. Run `parking_finish.sql` in the SQL editor. It swaps the data in one step and refuses an incomplete upload.

Until step 5 the app shows only car parks that MobiData BW lists.
