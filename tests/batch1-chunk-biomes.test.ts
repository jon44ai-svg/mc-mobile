import { describe, expect, it } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import {
  CHUNK_WATER_LEVEL,
  CHUNK_Y,
  chunkBiomeAt,
  chunkHeightAt,
  chunkIndex,
  generateChunk,
} from '../src/domain/terrain/chunk-generator';
import { TerrainGenerator } from '../src/domain/terrain/terrain-generator';

/**
 * Batch 1 chunk-streaming parity (#19 rivers & lakes, #20
 * jungle/swamp/savanna): the streaming generator must contain the same
 * worldgen as the bounded TerrainGenerator, far from origin included —
 * normal-preset streaming is the main mode, so features that only exist
 * in bounded worlds would effectively not ship.
 */

const WL = CHUNK_WATER_LEVEL;

// Chunks ~640 blocks from origin in every quadrant (probed 2026-12-18:
// jungleLog 164, acaciaLog 44, mud 598, valley-water columns 311 across
// these 32 chunks / 4 seeds).
const FAR_CHUNKS: readonly (readonly [number, number])[] = [
  [40, 40],
  [-40, 40],
  [40, -40],
  [-40, -40],
  [0, 40],
  [-40, 0],
  [41, -39],
  [-39, 41],
];
const SEEDS = [42, 333, 777, 2024] as const;

const count = (data: Uint8Array, id: number): number => data.reduce((n, v) => n + (v === id ? 1 : 0), 0);

describe('chunk height/biome parity with bounded generator', () => {
  it('chunkHeightAt/chunkBiomeAt match TerrainGenerator at sampled world columns', () => {
    let heightMismatches = 0;
    let biomeMismatches = 0;
    let sampled = 0;
    const combos = [
      ...SEEDS.slice(0, 3).map((seed) => ({ seed, preset: 'normal' as const })),
      { seed: 42, preset: 'mountains' as const },
      { seed: 7, preset: 'flat' as const },
    ];
    for (const { seed, preset } of combos) {
      const gen = new TerrainGenerator({ seed, preset, waterLevel: WL, size: 96 });
      for (let x = -650; x <= 650; x += 13) {
        for (let z = -650; z <= 650; z += 13) {
          sampled++;
          const h = chunkHeightAt(seed, x, z, preset);
          if (h !== gen.heightAt(x, z)) heightMismatches++;
          // Biome given the (asserted-equal) height; the default-height
          // path is then equal by composition.
          if (chunkBiomeAt(seed, x, z, preset, h) !== gen.biomeAt(x, z)) biomeMismatches++;
        }
      }
    }
    expect(sampled).toBeGreaterThan(40_000);
    expect(heightMismatches).toBe(0);
    expect(biomeMismatches).toBe(0);
  });

  it('all nine biomes occur far from origin, new biomes are real regions', () => {
    const totals = new Map<string, number>();
    let columns = 0;
    for (const seed of SEEDS) {
      for (let x = -800; x < 800; x += 8) {
        for (let z = -800; z < 800; z += 8) {
          const biome = chunkBiomeAt(seed, x, z);
          totals.set(biome, (totals.get(biome) ?? 0) + 1);
          columns++;
        }
      }
    }
    for (const biome of ['plains', 'forest', 'desert', 'snow', 'beach', 'ocean', 'jungle', 'swamp', 'savanna']) {
      expect(totals.get(biome) ?? 0).toBeGreaterThan(0);
    }
    // Probed: jungle ~4.6%, swamp ~7.7%, savanna ~5.7% of columns.
    for (const biome of ['jungle', 'swamp', 'savanna']) {
      expect((totals.get(biome) ?? 0) / columns).toBeGreaterThan(0.01);
    }
  });
});

describe('chunk biomes & water features far from origin (#19/#20)', () => {
  const farChunks = SEEDS.flatMap((seed) =>
    FAR_CHUNKS.map(([cx, cz]) => ({ seed, cx, cz, data: generateChunk(seed, cx, cz) })),
  );

  const total = (id: number): number => farChunks.reduce((n, c) => n + count(c.data, id), 0);

  it('jungle, acacia and mud blocks occur in far chunks', () => {
    expect(total(BLOCK.jungleLog)).toBeGreaterThan(50);
    expect(total(BLOCK.jungleLeaves)).toBeGreaterThan(500);
    expect(total(BLOCK.acaciaLog)).toBeGreaterThan(10);
    expect(total(BLOCK.acaciaLeaves)).toBeGreaterThan(100);
    expect(total(BLOCK.mud)).toBeGreaterThan(200);
    // Oak trees survive alongside the new species.
    expect(total(BLOCK.log)).toBeGreaterThan(50);
  });

  it('jungle trees are tall (trunk runs of 7+)', () => {
    let maxRun = 0;
    for (const { data } of farChunks) {
      for (let lx = 0; lx < 16; lx++) {
        for (let lz = 0; lz < 16; lz++) {
          let run = 0;
          for (let y = 0; y < CHUNK_Y; y++) {
            run = data[chunkIndex(lx, y, lz)] === BLOCK.jungleLog ? run + 1 : 0;
            if (run > maxRun) maxRun = run;
          }
        }
      }
    }
    expect(maxRun).toBeGreaterThanOrEqual(7);
  });

  it('river/lake water sits below surrounding terrain with sand/clay/mud beds', () => {
    // Valley-water signature, as in the bounded worldgen tests: below
    // water level with notably higher land a few blocks away (carved
    // river channel / lake depression, not a broad ocean basin).
    let valleyWater = 0;
    let banked = 0;
    let dryValley = 0;
    for (const { seed, cx, cz, data } of farChunks) {
      for (let lx = 0; lx < 16; lx++) {
        for (let lz = 0; lz < 16; lz++) {
          const x = cx * 16 + lx;
          const z = cz * 16 + lz;
          const h = chunkHeightAt(seed, x, z);
          if (h >= WL) continue;
          const higher = (
            [
              [3, 0],
              [-3, 0],
              [0, 3],
              [0, -3],
            ] as const
          ).some(([dx, dz]) => chunkHeightAt(seed, x + dx, z + dz) > WL + 2);
          if (!higher) continue;
          valleyWater++;
          if (data[chunkIndex(lx, WL, lz)] !== BLOCK.water) dryValley++;
          const bed = data[chunkIndex(lx, h, lz)];
          if (bed === BLOCK.sand || bed === BLOCK.clay || bed === BLOCK.mud) banked++;
        }
      }
    }
    expect(valleyWater).toBeGreaterThan(100);
    expect(dryValley).toBe(0);
    expect(banked / valleyWater).toBeGreaterThan(0.85);
  });

  it('swamp pools dip below water level with mud beds', () => {
    let pools = 0;
    let violations = 0;
    for (const { seed, cx, cz, data } of farChunks) {
      for (let lx = 0; lx < 16; lx++) {
        for (let lz = 0; lz < 16; lz++) {
          const x = cx * 16 + lx;
          const z = cz * 16 + lz;
          const h = chunkHeightAt(seed, x, z);
          if (chunkBiomeAt(seed, x, z, 'normal', h) !== 'swamp' || h !== WL - 1) continue;
          pools++;
          if (data[chunkIndex(lx, h, lz)] !== BLOCK.mud) violations++;
          if (data[chunkIndex(lx, WL, lz)] !== BLOCK.water) violations++;
        }
      }
    }
    expect(pools).toBeGreaterThan(20);
    expect(violations).toBe(0);
  });

  it('flat preset far from origin has no rivers, lakes or new-biome blocks', () => {
    const data = generateChunk(777, -40, 40, 'flat');
    expect(count(data, BLOCK.water)).toBe(0);
    expect(count(data, BLOCK.mud)).toBe(0);
    expect(count(data, BLOCK.jungleLog)).toBe(0);
    expect(count(data, BLOCK.acaciaLog)).toBe(0);
    expect(chunkBiomeAt(777, -640, 640, 'flat')).toBe('plains');
  });
});

describe('chunk determinism & border continuity', () => {
  it('far chunks regenerate byte-identically; different seeds differ', () => {
    const a = generateChunk(777, 40, -40);
    const b = generateChunk(777, 40, -40);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const other = generateChunk(778, 40, -40);
    expect(Buffer.from(a).equals(Buffer.from(other))).toBe(false);
  });

  it('generated surface agrees with chunkHeightAt across chunk borders', () => {
    // Adjacent chunk pairs in both directions, far from origin: every
    // column's terrain surface is present at chunkHeightAt (no seam
    // column is shifted, missing or flooded above the water level),
    // including columns on the shared border.
    let violations = 0;
    for (const [cx, cz] of [
      [40, 40],
      [41, 40],
      [40, 41],
      [-41, -40],
      [-40, -40],
    ] as const) {
      const data = generateChunk(777, cx, cz);
      for (let lx = 0; lx < 16; lx++) {
        for (let lz = 0; lz < 16; lz++) {
          const h = chunkHeightAt(777, cx * 16 + lx, cz * 16 + lz);
          const surface = data[chunkIndex(lx, h, lz)];
          if (surface === AIR || surface === BLOCK.water) violations++;
          const atWaterLevel = data[chunkIndex(lx, WL, lz)];
          if (h < WL && atWaterLevel !== BLOCK.water) violations++;
          if (h >= WL && atWaterLevel === BLOCK.water) violations++;
        }
      }
    }
    expect(violations).toBe(0);
  });

  it('adjacent-column steps are usually gentle; steep steps are river/swamp banks, not seams', () => {
    // The bounded shaping itself steps >2 at carved river banks and
    // swamp pool edges (~4% of adjacent pairs, probed), identically in
    // chunk interiors and at seams because height is a pure function of
    // world coords. Assert the gentle majority and that seam pairs are
    // no steeper than interior pairs on average.
    let total = 0;
    let gentle = 0;
    let seamTotal = 0;
    let seamStepSum = 0;
    let interiorStepSum = 0;
    let interiorTotal = 0;
    for (const seed of [42, 333, 777]) {
      // Windows straddling chunk seams (x = cx*16-1 -> cx*16 is the seam
      // pair; its neighbours are interior pairs at the same z).
      for (let cx = -40; cx <= 40; cx += 2) {
        for (let dx = -2; dx <= 1; dx++) {
          const x = cx * 16 + dx;
          for (let z = -640; z < 640; z += 8) {
            const step = Math.abs(chunkHeightAt(seed, x, z) - chunkHeightAt(seed, x + 1, z));
            total++;
            if (step <= 2) gentle++;
            if (dx === -1) {
              seamTotal++;
              seamStepSum += step;
            } else {
              interiorTotal++;
              interiorStepSum += step;
            }
          }
        }
      }
    }
    expect(gentle / total).toBeGreaterThan(0.9);
    expect(seamTotal).toBeGreaterThan(0);
    expect(seamStepSum / seamTotal).toBeLessThanOrEqual(interiorStepSum / interiorTotal + 0.25);
  });
});
