import { expect, test } from 'vitest';

import { MOB_TEXTURE_CONFIG } from '../src/config/mob-textures';
import { MOB_DEFS } from '../src/domain/entities';
import type { MobKind } from '../src/domain/entities';
import { MOB_MODELS } from '../src/infrastructure/render/mob-models';
import type { MobFace } from '../src/infrastructure/render/mob-texture-paint';
import {
  MOB_ATLAS_HEIGHT,
  MOB_ATLAS_WIDTH,
  MOB_FACE_ORDER,
  MOB_PARTS,
  MOB_PART_KEYS,
  generateMobAtlasPixels,
  mobFaceUvRect,
} from '../src/infrastructure/render/mob-textures';
import type { MobPartKey } from '../src/infrastructure/render/mob-textures';

const FACE = MOB_TEXTURE_CONFIG.facePx;
const ATLAS = generateMobAtlasPixels();
const CELL = FACE + MOB_TEXTURE_CONFIG.padPx * 2;
const KINDS: readonly MobKind[] = ['pig', 'sheep', 'bunny', 'chicken', 'zombie', 'skeleton'];
if (KINDS.length !== Object.keys(MOB_DEFS).length) throw new Error('KINDS out of sync with MOB_DEFS');

function facePixels(part: MobPartKey, face: MobFace): Uint8ClampedArray {
  const { data, width } = ATLAS;
  const x0 = MOB_FACE_ORDER.indexOf(face) * CELL + MOB_TEXTURE_CONFIG.padPx;
  const y0 = MOB_PART_KEYS.indexOf(part) * CELL + MOB_TEXTURE_CONFIG.padPx;
  const out = new Uint8ClampedArray(FACE * FACE * 4);
  for (let y = 0; y < FACE; y++) {
    const start = ((y0 + y) * width + x0) * 4;
    out.set(data.subarray(start, start + FACE * 4), y * FACE * 4);
  }
  return out;
}

function pixelAt(pixels: Uint8ClampedArray, x: number, y: number): [number, number, number] {
  const o = (y * FACE + x) * 4;
  return [pixels[o] ?? 0, pixels[o + 1] ?? 0, pixels[o + 2] ?? 0];
}

function distinctColours(pixels: Uint8ClampedArray): number {
  const seen = new Set<string>();
  for (let o = 0; o < pixels.length; o += 4) seen.add(`${pixels[o]},${pixels[o + 1]},${pixels[o + 2]}`);
  return seen.size;
}

function isDark([r, g, b]: [number, number, number]): boolean {
  return r < 70 && g < 70 && b < 80;
}

test('atlas dimensions cover every part x six faces with padding', () => {
  expect(MOB_ATLAS_WIDTH).toBe(6 * CELL);
  expect(MOB_ATLAS_HEIGHT).toBe(MOB_PART_KEYS.length * CELL);
  const { data, width, height } = ATLAS;
  expect([width, height]).toEqual([MOB_ATLAS_WIDTH, MOB_ATLAS_HEIGHT]);
  expect(data.length).toBe(width * height * 4);
  let opaque = 0;
  for (let o = 3; o < data.length; o += 4) if (data[o] === 255) opaque++;
  expect(opaque).toBe(width * height);
});

test('generation is deterministic (seeded noise, no Math.random)', () => {
  expect(Buffer.from(ATLAS.data).equals(Buffer.from(generateMobAtlasPixels().data))).toBe(true);
});

test('every species in defs has textured parts used by its model, no orphans', () => {
  const used = new Set<MobPartKey>();
  for (const kind of KINDS) {
    expect(MOB_PARTS[kind].length).toBeGreaterThan(0);
    const spec = MOB_MODELS[kind];
    for (const box of spec.boxes) used.add(box.part);
    for (const leg of spec.legs) used.add(leg[5]);
    for (const arm of spec.arms ?? []) used.add(arm[5]);
  }
  expect(used.size).toBe(MOB_PART_KEYS.length);
  expect(MOB_PART_KEYS.every((key) => used.has(key))).toBe(true);
});

test('faces are detailed, not flat: many colours per face', () => {
  for (const part of MOB_PART_KEYS) {
    for (const face of MOB_FACE_ORDER) {
      expect(distinctColours(facePixels(part, face))).toBeGreaterThan(24);
    }
  }
});

test('front faces differ from sides/back/top (per-face mapping)', () => {
  const heads: MobPartKey[] = ['pig.head', 'sheep.face', 'bunny.head', 'chicken.head', 'zombie.head', 'skeleton.skull'];
  for (const head of heads) {
    const front = Buffer.from(facePixels(head, 'pz'));
    const others: readonly MobFace[] = ['px', 'nx', 'py', 'nz'];
    for (const other of others) {
      expect(front.equals(Buffer.from(facePixels(head, other)))).toBe(false);
    }
  }
});

test('eyes are painted dark on the front only', () => {
  const front = facePixels('pig.head', 'pz');
  expect(isDark(pixelAt(front, 7, 12))).toBe(true);
  expect(isDark(pixelAt(front, 23, 12))).toBe(true);
  expect(isDark(pixelAt(facePixels('pig.head', 'nz'), 7, 12))).toBe(false);
  const skull = facePixels('skeleton.skull', 'pz');
  expect(isDark(pixelAt(skull, 6, 13))).toBe(true);
  expect(isDark(pixelAt(facePixels('skeleton.skull', 'py'), 9, 13))).toBe(false);
});

test('signature details: pig nostrils, orange beak, zombie mouth', () => {
  const snout = facePixels('pig.snout', 'pz');
  const nostril = pixelAt(snout, 10, 16); // deep-pink nostril
  expect([nostril[0] < 150, nostril[1] < 80]).toEqual([true, true]);
  expect(pixelAt(snout, 22, 16)[1]).toBeLessThan(80);
  const [r, g] = pixelAt(facePixels('chicken.beak', 'pz'), 16, 6);
  expect(r).toBeGreaterThan(200); // orange beak
  expect(g).toBeGreaterThan(110);
  expect(isDark(pixelAt(facePixels('zombie.head', 'pz'), 16, 28))).toBe(true); // mouth
});

test('padding replicates edge pixels (bleed guard)', () => {
  const { data, width } = ATLAS;
  const pad = MOB_TEXTURE_CONFIG.padPx;
  const samples: readonly (readonly [number, number])[] = [
    [0, 4],
    [5, 0],
    [MOB_PART_KEYS.length - 1, 5],
  ];
  for (const [row, col] of samples) {
    const x0 = col * CELL + pad;
    const y0 = row * CELL + pad;
    const edge = ((y0 + 3) * width + x0) * 4;
    const padded = ((y0 + 3) * width + x0 - pad) * 4;
    expect([...data.subarray(padded, padded + 3)]).toEqual([...data.subarray(edge, edge + 3)]);
  }
});

test('UV rects stay inside their tile, inset from neighbours', () => {
  for (const part of MOB_PART_KEYS) {
    for (const face of MOB_FACE_ORDER) {
      const rect = mobFaceUvRect(part, face);
      expect(rect.u0).toBeGreaterThanOrEqual(0);
      expect(rect.u1).toBeLessThanOrEqual(1);
      expect(rect.v0).toBeGreaterThanOrEqual(0);
      expect(rect.v1).toBeLessThanOrEqual(1);
      expect(rect.u1 - rect.u0).toBeCloseTo((FACE - 1) / MOB_ATLAS_WIDTH, 6);
      expect(rect.v1 - rect.v0).toBeCloseTo((FACE - 1) / MOB_ATLAS_HEIGHT, 6);
    }
  }
  const front = mobFaceUvRect('pig.head', 'pz');
  const back = mobFaceUvRect('pig.head', 'nz');
  expect(front.u1).toBeLessThan(back.u0);
});
