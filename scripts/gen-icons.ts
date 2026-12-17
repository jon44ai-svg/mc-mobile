/**
 * Icon validator. Icons are derived from Jo's approved generated logo
 * (2026-12-18, see docs/DECISIONS.md) — the single procedural-art
 * exception — resized with PIL from the source webp. This script no
 * longer regenerates procedural icons; it verifies the committed logo
 * PNGs exist with the exact dimensions the manifest/index reference,
 * so CI fails if an icon is missing or swapped for a wrong size.
 *
 * Run: bun scripts/gen-icons.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url));

const targets: readonly { file: string; size: number }[] = [
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
  { file: 'maskable-512.png', size: 512 },
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'favicon-64.png', size: 64 },
  { file: 'logo-512.png', size: 512 },
];

let failed = false;
for (const { file, size } of targets) {
  const png = readFileSync(join(outDir, file));
  const signature = png.subarray(0, 8).toString('hex');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const ok = signature === '89504e470d0a1a0a' && width === size && height === size;
  console.log(`gen-icons: ${file} ${width}x${height} ${png.length} bytes ${ok ? 'ok' : 'MISMATCH'}`);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
