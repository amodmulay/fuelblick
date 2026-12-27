#!/usr/bin/env node
// Builds parking.csv and parking_finish.sql from a GeoJSON-seq extract (scripts/parking-extract.sh, docs/parking.md).
// Usage: node scripts/import-parking.mjs <in.geojsonseq> <outDir>
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { featureToEl, ringArea } from './lib/osm-import.mjs';
import { CSV_HEAD, csvRow, osmPlace, parkingFinishSql } from './lib/osm-parking.mjs';

const [input, outDir] = process.argv.slice(2);
if (!input || !outDir) { console.error('usage: node scripts/import-parking.mjs <in.geojsonseq> <outDir>'); process.exit(2); }

const rows = new Map(), kinds = { garage: 0, underground: 0, surface: 0 };
let read = 0;
for await (const line of createInterface({ input: createReadStream(input), crlfDelay: Infinity })) {
  if (!line.trim()) continue;
  read++;
  let f;
  try { f = JSON.parse(line); } catch { continue; }
  const el = featureToEl(f);
  const p = el && osmPlace({ ...el, area: ringArea(f.geometry) });
  if (p && !rows.has(p.id)) { rows.set(p.id, csvRow(p)); kinds[p.kind]++; }
}
if (!rows.size) { console.error(`no usable car parks in ${read} lines; nothing written`); process.exit(1); }

await mkdir(outDir, { recursive: true });
const csv = [CSV_HEAD, ...rows.values()].join('\n') + '\n';
await writeFile(join(outDir, 'parking.csv'), csv);
await writeFile(join(outDir, 'parking_finish.sql'), parkingFinishSql(rows.size) + '\n');
console.log(`read ${read} parking elements, kept ${rows.size} (${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(', ')})`);
console.log(`wrote parking.csv (${(Buffer.byteLength(csv) / 1e6).toFixed(1)} MB) and parking_finish.sql to ${outDir}`);
