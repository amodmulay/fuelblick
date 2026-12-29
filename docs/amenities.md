# Station amenities (OSM)

**Architecture.** `scripts/amenities-extract.sh` cuts fuel stations and nearby amenities out of a Geofabrik extract of Germany.
`scripts/import-amenities.mjs` turns that into SQL files (one upsert per chunk, plus a finish file).
The SQL goes into the Supabase table `tanken_station_amenities` (migration 0010), and `/api/amenities` only reads from it, with no upstream call.

**Monthly refresh** (the step-by-step runbook for an assistant is `docs/workflows/amenities-refresh.md`)
1. `npm run amenities:extract` (needs Docker; downloads the Germany extract, several GB, the first time, then reuses `data/`).
2. `npm run amenities:build` writes `data/sql/*.sql`.
3. Run the files in filename order, `99_finish.sql` last. Paste each into the Supabase SQL editor, or ask the assistant to run them with `execute_sql`. Each file is under 1.5 MB.
   `99_finish.sql` deletes rows from older imports and updates `tanken_amenities_meta`, which the API uses for `at`.

The importer needs Node 22.18 or newer (it imports the `.ts` helper directly). `npm run amenities:fixture` runs it on `scripts/fixtures/sample.geojsonseq` for a quick check.

**Never** put the service-role key in these files, in the SQL, or in the shell history.

**Verify after an import**
```sql
select count(*), count(*) filter (where shop ilike 'rewe to go%') as rewe_to_go, max(import_id) from public.tanken_station_amenities;
select * from public.tanken_amenities_meta;
```

**Licence.** The data is © OpenStreetMap contributors, ODbL. Attribution is on `/about`. The ODbL share-alike
duty applies to a derived database that is published or shared. Whether to offer it on request is the owner's decision.

**Known limits.** OSM coverage varies by region. Relations are skipped. A REWE To Go is sometimes missing or tagged as a plain shop.
Anchors are fuel elements. Amenities attach within 60 m, so a shop further away is not shown.

**Fixing a wrong or missing amenity.** Fix it in OpenStreetMap (e.g. `car_wash=yes` on the fuel node, or an `amenity=car_wash` point within 60 m); the next monthly import picks it up.
A direct `update public.tanken_station_amenities ...` shows up sooner (after the 24 h CDN cache) but is overwritten by the next import, so do both.
Manual patches so far: `n9667060938` (Aral, Lochhausener Str. 229, München) + carwash.
