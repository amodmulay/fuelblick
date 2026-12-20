// Draws Kiesel, the pebble mascot, into public/icons. Output is committed:  npm run icons
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public/icons');
mkdirSync(out, { recursive: true });

const INK = '#1C1C1A', PAPER = '#EDEBE6';
const BODY = 'M16 64C8 40 30 16 62 15c32-1 52 21 48 45-4 22-24 32-52 30-28-2-36-10-42-26z';
const face = `<circle cx="50" cy="50" r="6" fill="${PAPER}"/><circle cx="74" cy="50" r="6" fill="${PAPER}"/>
<path d="M55 64q7 6 14 0" fill="none" stroke="${PAPER}" stroke-width="4.5" stroke-linecap="round"/>`;

// 100x100 canvas; the pebble (drawn on 124x100) is scaled around its centre.
const icon = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" fill="${PAPER}"/>
<g transform="translate(50 50) scale(${0.65 * scale}) translate(-62 -53)"><path d="${BODY}" fill="${INK}"/>${face}</g></svg>`;

// Tab size: no mouth, bigger eyes. Colours flip with the browser's dark mode.
const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 3 104 100">
<style>.b{fill:${INK}}.e{fill:${PAPER}}@media (prefers-color-scheme:dark){.b{fill:${PAPER}}.e{fill:${INK}}}</style>
<path class="b" d="${BODY}"/><circle class="e" cx="50" cy="50" r="10"/><circle class="e" cx="76" cy="50" r="10"/></svg>
`;
writeFileSync(join(out, 'favicon.svg'), favicon);

const jobs = [['icon-192.png', 192, 1], ['icon-512.png', 512, 1], ['icon-maskable-512.png', 512, 0.85], ['apple-touch-icon.png', 180, 1]];
for (const [name, size, scale] of jobs) {
  await sharp(Buffer.from(icon(scale))).resize(size, size).png().toFile(join(out, name));
  console.log('wrote', name);
}
