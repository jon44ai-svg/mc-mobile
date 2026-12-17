/**
 * Procedural PWA icon generator: draws an isometric grass/dirt voxel cube
 * and encodes PNGs with a tiny pure-JS encoder (node:zlib deflate + CRC32),
 * so the repo needs no image dependency. Deterministic: re-running produces
 * byte-identical files (CI checks `git diff --exit-code public/icons`).
 *
 * Run: bun scripts/gen-icons.ts
 */
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

type Rgb = readonly [number, number, number];
type Point = readonly [number, number];

const SKY_TOP: Rgb = [0x8f, 0xc4, 0xe8]; // matches theme-color in index.html
const SKY_BOTTOM: Rgb = [0xd8, 0xee, 0xf9];
const GRASS: Rgb = [0x5d, 0xa3, 0x3a];
const GRASS_SIDE: Rgb = [0x4c, 0x8a, 0x2f];
const DIRT_LEFT: Rgb = [0x8a, 0x5a, 0x33];
const DIRT_RIGHT: Rgb = [0x6f, 0x45, 0x25];

// Isometric cube faces in unit space (center origin, radius 1).
const SQ3_2 = Math.sqrt(3) / 2;
const TOP_FACE: readonly Point[] = [
  [0, -1],
  [SQ3_2, -0.5],
  [0, 0],
  [-SQ3_2, -0.5],
];
const LEFT_FACE: readonly Point[] = [
  [-SQ3_2, -0.5],
  [0, 0],
  [0, 1],
  [-SQ3_2, 0.5],
];
const RIGHT_FACE: readonly Point[] = [
  [0, 0],
  [SQ3_2, -0.5],
  [SQ3_2, 0.5],
  [0, 1],
];

function inPolygon(x: number, y: number, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a === undefined || b === undefined) continue;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Deterministic per-cell shade noise so faces look blocky, not flat. */
function shadeFactor(cellX: number, cellY: number): number {
  let h = (cellX * 374_761_393 + cellY * 668_265_263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1_274_126_177);
  return 0.92 + ((((h ^ (h >> 16)) >>> 0) % 1000) / 1000) * 0.16;
}

function shade(color: Rgb, factor: number): Rgb {
  return [
    Math.min(255, Math.round(color[0] * factor)),
    Math.min(255, Math.round(color[1] * factor)),
    Math.min(255, Math.round(color[2] * factor)),
  ];
}

function pixelAt(u: number, v: number, radius: number): Rgb {
  // u,v in [0,1) icon space; convert to cube unit space.
  const x = (u - 0.5) / radius;
  const y = (v - 0.5) / radius;
  const cell = 8; // blocky cells across the cube diameter
  const f = shadeFactor(Math.floor((x + 1) * cell), Math.floor((y + 1) * cell));
  if (inPolygon(x, y, TOP_FACE)) return shade(GRASS, f);
  if (inPolygon(x, y, LEFT_FACE)) return shade(y < -0.28 ? GRASS_SIDE : DIRT_LEFT, f);
  if (inPolygon(x, y, RIGHT_FACE)) return shade(y < -0.28 ? GRASS_SIDE : DIRT_RIGHT, f * 0.94);
  const t = v;
  return [
    Math.round(SKY_TOP[0] + (SKY_BOTTOM[0] - SKY_TOP[0]) * t),
    Math.round(SKY_TOP[1] + (SKY_BOTTOM[1] - SKY_TOP[1]) * t),
    Math.round(SKY_TOP[2] + (SKY_BOTTOM[2] - SKY_TOP[2]) * t),
  ];
}

/** Render RGBA pixels, 2x2 supersampled for anti-aliased cube edges. */
function render(size: number, padding: number): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const radius = 0.5 - padding;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const dy of [0.25, 0.75]) {
        for (const dx of [0.25, 0.75]) {
          const c = pixelAt((px + dx) / size, (py + dy) / size, radius);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const i = (py * size + px) * 4;
      rgba[i] = Math.round(r / 4);
      rgba[i + 1] = Math.round(g / 4);
      rgba[i + 2] = Math.round(b / 4);
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

// --- minimal PNG encoder ----------------------------------------------------
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb8_8320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xff_ff_ff_ff;
  for (const byte of buf) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xff_ff_ff_ff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(size: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let py = 0; py < size; py++) {
    raw[py * (1 + size * 4)] = 0; // filter: none
    raw.set(rgba.subarray(py * size * 4, (py + 1) * size * 4), py * (1 + size * 4) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- generate ---------------------------------------------------------------
const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const targets: readonly { file: string; size: number; padding: number }[] = [
  { file: 'icon-192.png', size: 192, padding: 0.08 },
  { file: 'icon-512.png', size: 512, padding: 0.08 },
  // Maskable: cube inside the central safe zone, background full-bleed.
  { file: 'maskable-512.png', size: 512, padding: 0.2 },
  { file: 'apple-touch-icon.png', size: 180, padding: 0.08 },
];

for (const { file, size, padding } of targets) {
  const png = encodePng(size, render(size, padding));
  writeFileSync(join(outDir, file), png);
  console.log(`gen-icons: ${file} ${size}x${size} ${png.length} bytes`);
}
