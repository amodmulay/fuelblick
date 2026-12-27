# EV charging prices (Electricity mode), archived 2026-12-27

Removed from the app because cars already show charging prices. Nothing here is imported, built or deployed
(`.vercelignore` leaves `archive/` out, and Vercel only turns files in `/api` into functions).

| File | Was |
|---|---|
| `api/ev.ts` | `/api/ev`: charging sites and tariffs from MobiData BW OCPDB (no key) |
| `api/_lib/ev.ts`, `ev.test.ts` | OCPI helpers and tests (`npx vitest run` still picks the test up; it needs no network) |
| `src/lib/ev.ts` | Mode, preferred site, fetch and ranking |
| `src/components/Electric.tsx` | The Electricity screen |
| `docs/ev-prices-plan.md` | Plan, data sources, decisions |

## Bring it back

1. Move the files to the same paths from the repo root. This adds one Vercel function (Hobby allows 12).
2. Restore the wiring. The last commit with the feature is `4c625e4`; `git diff <this archive commit> 4c625e4 -- src api vercel.json` shows it:
   mode switch, settings and kWh amount (`App.tsx`, `lib/fill.ts`), setup choice (`Setup.tsx`), `EV_URL`, error area `api:ev`,
   events `ev_view` and `mode_change`, admin tiles, About and Privacy text, `maxDuration` 30 s for `api/ev.ts`.
3. Update `docs/CODEMAP.md`, `docs/architecture.svg` and `CLAUDE.md`.

Old devices may still hold `tanken-mode`, `tanken-ev-pref` and `tanken-ev` in localStorage; nothing reads them now.
Past `ev_view` and `mode_change` events stay in Supabase until the normal 13-month purge.
