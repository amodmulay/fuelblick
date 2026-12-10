// Rasterises a simple fuel-drop glyph on paper into public/icons. Output is committed:  npm run icons
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public/icons');
mkdirSync(out, { recursive: true });

// 100x100 canvas; glyph is a drop with a small inner highlight, scaled around the centre.
const svg = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" fill="#EDEBE6"/>
<g transform="translate(50 52) scale(${scale}) translate(-50 -50)" fill="none" stroke="#1C1C1A" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
<path d="M50 14C50 14 26 42 26 59a24 24 0 0 0 48 0C74 42 50 14 50 14z"/>
<path d="M38 60a12 12 0 0 0 10 12"/>
</g></svg>`;

const jobs = [['icon-192.png', 192, 1], ['icon-512.png', 512, 1], ['icon-maskable-512.png', 512, 0.7], ['apple-touch-icon.png', 180, 1]];
for (const [name, size, scale] of jobs) {
  await sharp(Buffer.from(svg(scale))).resize(size, size).png().toFile(join(out, name));
  console.log('wrote', name);
}
