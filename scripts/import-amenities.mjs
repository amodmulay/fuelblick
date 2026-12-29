#!/usr/bin/env node
// Builds SQL files for tanken_station_amenities from a GeoJSON-seq extract (see scripts/amenities-extract.sh, docs/amenities.md).
// Usage: node scripts/import-amenities.mjs <in.geojsonseq> <outDir> [importId]   (importId defaults to today, YYYYMMDD)
// Streams the input twice (fuel stations first, then amenities), so memory stays at the size of the filtered lists.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildAnchorRows, tagsToAmenities } from '../api/_lib/amenities.ts';
import { chunkSql, featureToEl, finishSql } from './lib/osm-import.mjs';

const [input, outDir, idArg] = process.argv.slice(2);
if (!input || !outDir) {
  console.error('usage: node scripts/import-amenities.mjs <in.geojsonseq> <outDir> [importId]');
  process.exit(2);
}
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const importId = idArg || today;

/** Calls onEl for every usable element. Returns the number of lines skipped (bad JSON or no usable id/geometry). */
async function readElements(file, onEl) {
  let skipped = 0;
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let feature;
    try { feature = JSON.parse(line); } catch { skipped++; continue; }
    const el = featureToEl(feature);
    if (el) onEl(el); else skipped++;
  }
  return skipped;
}

// Pass 1: fuel stations.
const fuel = [];
const skipped = await readElements(input, (el) => { if (el.tags?.amenity === 'fuel') fuel.push(el); });

// Pass 2: amenities that could attach to a station.
const others = [];
await readElements(input, (el) => {
  if (el.tags?.amenity !== 'fuel' && tagsToAmenities(el.tags).length > 0) others.push(el);
});

const rows = buildAnchorRows(fuel, others);
const unique = new Set(rows.map((r) => r.osmId)).size;
const perItem = { shop: 0, carwash: 0, cafe: 0, toilets: 0, ev: 0, food: 0 };
for (const r of rows) for (const k of r.items) perItem[k]++;
const reweToGo = rows.filter((r) => /rewe to go/i.test(r.shop ?? '')).length;

if (!fuel.length || !rows.length) {
  console.error(`no usable data: fuel elements ${fuel.length}, rows ${rows.length}; nothing written`);
  process.exit(1);
}

const chunks = chunkSql(rows, importId);
await mkdir(outDir, { recursive: true });
for (const f of await readdir(outDir)) if (f.endsWith('.sql')) await unlink(join(outDir, f));
const width = Math.max(2, String(chunks.length).length);
for (let i = 0; i < chunks.length; i++) {
  await writeFile(join(outDir, `${String(i + 1).padStart(width, '0')}_chunk.sql`), chunks[i] + '\n');
}
await writeFile(join(outDir, '99_finish.sql'), finishSql(importId, unique) + '\n');

console.log(`import id: ${importId}`);
console.log(`fuel elements: ${fuel.length}`);
console.log(`rows: ${unique}`);
console.log(`chunks: ${chunks.length}`);
console.log(`skipped lines: ${skipped}`);
console.log(`items: ${Object.entries(perItem).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log(`rewe-to-go: ${reweToGo}`);
console.log(`wrote ${chunks.length} chunk file(s) and 99_finish.sql to ${outDir}`);
