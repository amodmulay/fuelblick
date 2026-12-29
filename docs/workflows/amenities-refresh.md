# Workflow: refresh station amenities (OSM → Supabase)

Run this when told "run the amenities refresh workflow" (recommended every 1–3 months). Background: `docs/amenities.md`.
Supabase project `tanken`, ref `xlhvkmxivwmlotwystyr` (not `patha`). Table `tanken_station_amenities`, meta table `tanken_amenities_meta`.

## Rules
- Never read `.env*`. Never put a Supabase service key in files, SQL, chat or shell history. Load via the Supabase MCP `execute_sql` tool or the Supabase SQL editor only.
- Work on a branch, not `main`. Pushing to `main` is a production deploy: only with the user's go-ahead. This workflow changes data, not code, so normally nothing needs pushing.
- The import is idempotent (`on conflict (osm_id) do update`), so any batch can be retried. `99_finish.sql` must run LAST; until then `/api/amenities` still serves the previous import.
- Supabase MCP sometimes returns Cloudflare 502 or "confirmation expired": wait ~60 s, resend the same batch.

## 1. Extract (needs Docker running)
```
npm run amenities:extract     # first run downloads ~4.6 GB to data/ (git-ignored); later runs re-download the extract for freshness
npm run amenities:build       # writes data/sql/01_chunk.sql … NN_chunk.sql + 99_finish.sql
```
The build prints rows, chunks, rewe-to-go count and the import id (the date, e.g. `20270301`).
Sanity: rows should be roughly 6–8 k (last: 6,581, 177 REWE To Go). A drop of more than ~20 % means a bad extract: stop and ask.

## 2. Load
Two ways, tell the user the cost and let them choose:
- **Cheap (preferred):** the user pastes each `data/sql/NN_chunk.sql` into the Supabase SQL editor in filename order (each < 1.5 MB), then `99_finish.sql` last.
- **Via the assistant (token-heavy: ~60–110 k tokens per 1,500-row chunk):** read each chunk file in ~100-row slices (line 1 is the header, rows follow, the last line is the on-conflict tail) and send each slice with `execute_sql` in this form, dropping the trailing `,'<importid>'` column of every row and doubling any `'` in names:
```
insert into public.tanken_station_amenities (osm_id,lat,lng,cell_lat,cell_lng,brand,items,shop,import_id)
select v.a,v.b,v.c,v.d,v.e,v.f,v.g::text[],v.h,'<importid>' from (values
('n123',51.0,13.6,1020,272,'Shell','{shop,carwash}',NULL),
...
) v(a,b,c,d,e,f,g,h)
on conflict (osm_id) do update set lat=excluded.lat, lng=excluded.lng, cell_lat=excluded.cell_lat, cell_lng=excluded.cell_lng, brand=excluded.brand, items=excluded.items, shop=excluded.shop, import_id=excluded.import_id, updated_at=now();
```
  Append `select count(*) from public.tanken_station_amenities;` to a batch about every 1,000 rows and check it equals (old rows + rows loaded so far) while old rows are still present (upserts replace by osm_id, so the count stays ≈ max(old, new)); a mismatch means a lost batch: resend it.

## 3. Finish
Run `data/sql/99_finish.sql` (deletes rows of older imports, writes the `tanken_amenities_meta` row). Then verify:
```sql
select (select count(*) from public.tanken_station_amenities) n,
       (select count(*) from public.tanken_station_amenities where shop ilike 'rewe to go%') rewe,
       (select max(import_id) from public.tanken_station_amenities) imp, m.* from public.tanken_amenities_meta m;
```
Expect `n` = build row count, `imp` = new import id, `m.row_count` = `n`.

## 4. Re-apply manual patches
A new import overwrites hand edits. Re-run the patches listed in `docs/amenities.md` ("Manual patches so far"), or better: confirm the OSM fix landed and skip them. Current list:
```sql
update public.tanken_station_amenities set items = '{shop,carwash}', updated_at = now() where osm_id = 'n9667060938';  -- Aral, Lochhausener Str. 229, München
```

## 5. Check the result
- `/api/amenities?lat=52.50&lng=13.35` on production or the preview returns `anchors` and the new `at` timestamp (coordinates must be on the 0.05 grid; the response is CDN-cached for 24 h).
- Open the app on a Berlin or München station and confirm amenity icons show on the Hero and Nearby cards.
- If the shop-name filter changes, edit `keepShop` in `scripts/lib/osm-import.mjs`, update its test, run `npx vitest run scripts`, and `npm run build` once.

## 6. Wrap up
Report: row count, REWE To Go count, import id, anything skipped or retried. Update the "Manual patches" list in `docs/amenities.md` if it changed. Remove nothing from `data/` unless the user asks.
