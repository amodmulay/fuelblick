# Parking

**Architecture.** "Find parking" on the home screen opens its own screen, independent of fuel stations: car parks around the user or a typed
destination, nearest first. Tapping one opens driving directions in Google Maps. Data comes from `/api/parking`, which joins:
- `parking_places` (Supabase, migration 0013): public car parks from OpenStreetMap, imported from the monthly Overture Maps release (public files on S3, ODbL).
- MobiData BW ParkAPI: live free spaces, no key. Shown for 30 minutes after the operator's timestamp, then hidden.

Either half can fail and the other is still served. The two datasets are stored apart and joined per answer.

**What is listed** (`scripts/lib/osm-parking.mjs`): garages, park and ride, and open lots with 20 or more spaces (or 500 m² when the size is not tagged).
Private, customer-only and roadside parking is left out.

**Licences.** OSM is ODbL. ParkAPI sources are used only when they state an open licence in `/sources` (`openSources`). Many state none, among them
Stuttgart's car parks and PBW, although the dataset page says dl-de/by-2-0. Once MobiData BW confirms a source, add its uid to `CONFIRMED` in `api/_lib/parking.ts`.

**First load, and refresh every few months**
1. Once: run `supabase/migrations/0013_parking_places.sql` in the Supabase SQL editor (done 27 Dec 2026).
2. `pip install pyarrow shapely`, then `npm run parking:extract` (about a minute; no Docker, no large download).
3. `npm run parking:build` prints the row count and writes `data/parking/parking.csv` and `parking_finish.sql`.
   Sanity: about 130,000 rows (first import: 130,549 from release 2026-12-16.0). A drop of more than 20 % means a bad extract.
4. Supabase > Table Editor > `parking_import` > Insert > Import data from CSV: upload `parking.csv` (about 8 MB).
5. Run `parking_finish.sql` in the SQL editor. It swaps the data in one step and refuses an incomplete upload.

Until step 5 the app shows only car parks that MobiData BW lists. The table takes about 34 MB.
