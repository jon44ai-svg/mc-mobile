import { describe, expect, it } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import { WATER_LEVEL, WORLD_HEIGHT } from '../src/config/config';
import { ChunkedWorld } from '../src/domain/chunked-world';
import {
  CHUNK_WATER_LEVEL,
  CHUNK_Y,
  chunkHeightAt,
  chunkIndex,
  generateChunk,
} from '../src/domain/terrain/chunk-generator';
import { GEN_VERSION, TerrainGenerator } from '../src/domain/terrain/terrain-generator';
import { diamondMaxY, oreMaxY, GOLD_MAX_HEIGHT_FRACTION, IRON_MAX_HEIGHT_FRACTION } from '../src/domain/terrain/tuning';
import { World } from '../src/domain/world';

/**
 * World height 96 (2026-12-19 world-size wave, GEN_VERSION 4): water
 * level 26 (11 * 96/40 = 26.4), normal surface ~32, caves/ores in the
 * deeper underground, every preset comfortably below the ceiling.
 * Golden hashes pin GEN_VERSION 4 output; regenerate them only with a
 * deliberate worldgen change and a GEN_VERSION bump.
 */

const fnv1a = (data: Uint8Array): string => {
  let hash = 0x811c9dc5;
  for (const byte of data) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

function sampleHeights(preset: 'normal' | 'mountains' | 'flat'): number[] {
  const heights: number[] = [];
  for (let x = -256; x < 256; x += 2)
    for (let z = -256; z < 256; z += 2) heights.push(chunkHeightAt(1337, x, z, preset));
  // oxlint-disable-next-line unicorn/no-array-sort -- local scratch array; toSorted is ES2023, lib is ES2022
  return heights.sort((a, b) => a - b);
}

describe('world height 96 contract', () => {
  it('constants: height 96, water level 26, chunk height follows', () => {
    expect(WORLD_HEIGHT).toBe(96);
    expect(WATER_LEVEL).toBe(26);
    expect(CHUNK_Y).toBe(WORLD_HEIGHT);
    expect(CHUNK_WATER_LEVEL).toBe(WATER_LEVEL);
    expect(GEN_VERSION).toBe(4);
    expect(new ChunkedWorld({ seed: 1 }).sy).toBe(96);
  });

  it('normal surface distribution centres on ~32', () => {
    const heights = sampleHeights('normal');
    const mean = heights.reduce((sum, h) => sum + h, 0) / heights.length;
    const median = heights[Math.floor(heights.length / 2)] ?? 0;
    const p95 = heights[Math.floor(heights.length * 0.95)] ?? 0;
    // Probed seed 1337: mean 31.7, median 32, p95 39, min 21, max 43,
    // 11.8% of columns below water level.
    expect(mean).toBeGreaterThan(29);
    expect(mean).toBeLessThan(34);
    expect(median).toBeGreaterThanOrEqual(30);
    expect(median).toBeLessThanOrEqual(34);
    expect(p95).toBeLessThanOrEqual(46); // theoretical normal maximum
    expect(heights[0]).toBeGreaterThanOrEqual(15);
    const belowWater = heights.filter((h) => h < WATER_LEVEL).length / heights.length;
    expect(belowWater).toBeGreaterThan(0.05);
    expect(belowWater).toBeLessThan(0.25);
  });

  it('every preset stays well below 96; flat is level, island edges are ocean', () => {
    const mountains = sampleHeights('mountains');
    // Theoretical mountains maximum: 26 + 4 + 18 + 20 = 68.
    expect(mountains[mountains.length - 1]).toBeLessThanOrEqual(68);
    expect(mountains[Math.floor(mountains.length / 2)]).toBeGreaterThan(32); // taller than normal
    const flat = sampleHeights('flat');
    expect(flat[0]).toBe(WATER_LEVEL + 1);
    expect(flat[flat.length - 1]).toBe(WATER_LEVEL + 1);
    for (const size of [48, 1024]) {
      const island = new TerrainGenerator({ seed: 1337, preset: 'island', waterLevel: WATER_LEVEL, size });
      expect(island.heightAt(0, Math.floor(size / 2), WORLD_HEIGHT, size, size)).toBeLessThan(WATER_LEVEL);
      expect(island.heightAt(Math.floor(size / 2), Math.floor(size / 2), WORLD_HEIGHT, size, size)).toBeGreaterThan(
        WATER_LEVEL,
      );
    }
  });

  it('caves carve the deep underground; bedrock floor intact', () => {
    let caveAir = 0;
    let deepCaveAir = 0;
    let underground = 0;
    let bedrockFloor = 0;
    let floorBreaches = 0;
    for (let cx = -2; cx < 2; cx++)
      for (let cz = -2; cz < 2; cz++) {
        const data = generateChunk(1337, cx, cz);
        for (let lx = 0; lx < 16; lx++)
          for (let lz = 0; lz < 16; lz++) {
            const h = chunkHeightAt(1337, cx * 16 + lx, cz * 16 + lz);
            if (data[chunkIndex(lx, 0, lz)] === BLOCK.bedrock) bedrockFloor++;
            if (data[chunkIndex(lx, 1, lz)] === AIR) floorBreaches++;
            if (h <= WATER_LEVEL) continue;
            for (let y = 2; y <= h - 3; y++) {
              underground++;
              if (data[chunkIndex(lx, y, lz)] === AIR) {
                caveAir++;
                if (y < WATER_LEVEL) deepCaveAir++;
              }
            }
          }
      }
    expect(bedrockFloor).toBe(16 * 256);
    expect(floorBreaches).toBe(0);
    expect(caveAir / underground).toBeGreaterThan(0.01);
    expect(caveAir / underground).toBeLessThan(0.15);
    expect(deepCaveAir).toBeGreaterThan(0); // caves exist far below the surface
  }, 60_000);

  it('ore depth bands rescale with height (diamond <=14, gold <=24, iron <=48)', () => {
    expect(diamondMaxY(WORLD_HEIGHT)).toBe(14);
    expect(oreMaxY(GOLD_MAX_HEIGHT_FRACTION, WORLD_HEIGHT)).toBe(24);
    expect(oreMaxY(IRON_MAX_HEIGHT_FRACTION, WORLD_HEIGHT)).toBe(48);
    const counts = new Map<number, number>();
    const maxY = new Map<number, number>();
    for (let cx = -2; cx < 2; cx++)
      for (let cz = -2; cz < 2; cz++) {
        const data = generateChunk(1337, cx, cz);
        for (let y = 0; y < CHUNK_Y; y++)
          for (let i = 0; i < 256; i++) {
            const id = data[y * 256 + i] ?? AIR;
            if (id === BLOCK.diamondOre || id === BLOCK.goldOre || id === BLOCK.ironOre || id === BLOCK.coalOre) {
              counts.set(id, (counts.get(id) ?? 0) + 1);
              maxY.set(id, Math.max(maxY.get(id) ?? 0, y));
            }
          }
      }
    expect(counts.get(BLOCK.diamondOre) ?? 0).toBeGreaterThan(0);
    expect(counts.get(BLOCK.goldOre) ?? 0).toBeGreaterThan(0);
    expect(counts.get(BLOCK.ironOre) ?? 0).toBeGreaterThan(0);
    expect(counts.get(BLOCK.coalOre) ?? 0).toBeGreaterThan(counts.get(BLOCK.ironOre) ?? 0);
    expect(maxY.get(BLOCK.diamondOre) ?? 0).toBeLessThanOrEqual(14);
    expect(maxY.get(BLOCK.goldOre) ?? 0).toBeLessThanOrEqual(24);
    expect(maxY.get(BLOCK.ironOre) ?? 0).toBeLessThanOrEqual(48);
  }, 60_000);

  it('trees and structures are not clipped by the ceiling', () => {
    const world = new World({ sizeX: 96, sizeY: WORLD_HEIGHT, sizeZ: 96 });
    new TerrainGenerator({ seed: 1337, preset: 'mountains', waterLevel: WATER_LEVEL, size: 96 }).generate(world);
    let highest = 0;
    let logs = 0;
    for (let y = 0; y < WORLD_HEIGHT; y++)
      for (let z = 0; z < 96; z++)
        for (let x = 0; x < 96; x++) {
          const id = world.get(x, y, z);
          if (id !== AIR) highest = Math.max(highest, y);
          if (id === BLOCK.log || id === BLOCK.jungleLog || id === BLOCK.acaciaLog) logs++;
        }
    expect(logs).toBeGreaterThan(0);
    // Mountains ground <= 68, tallest tree/structure adds <= 11.
    expect(highest).toBeLessThanOrEqual(80);
    expect(highest).toBeLessThan(WORLD_HEIGHT - 8);
  }, 60_000);

  it('determinism golden hashes (GEN_VERSION 4)', () => {
    expect(fnv1a(generateChunk(1337, 0, 0))).toBe('fddd912f');
    expect(fnv1a(generateChunk(1337, -3, 5, 'mountains'))).toBe('05120ae9');
    expect(fnv1a(generateChunk(7, 2, -2, 'flat'))).toBe('ea731113');
    const bounded = new World({ sizeX: 48, sizeY: WORLD_HEIGHT, sizeZ: 48 });
    new TerrainGenerator({ seed: 1337, preset: 'normal', waterLevel: WATER_LEVEL, size: 48 }).generate(bounded);
    expect(fnv1a(bounded.data)).toBe('307191cc');
    const island = new World({ sizeX: 48, sizeY: WORLD_HEIGHT, sizeZ: 48 });
    new TerrainGenerator({ seed: 1337, preset: 'island', waterLevel: WATER_LEVEL, size: 48 }).generate(island);
    expect(fnv1a(island.data)).toBe('8fe40f62');
  }, 60_000);

  it('ChunkedWorld streams at 96 tall, far from origin', () => {
    const world = new ChunkedWorld({ seed: 1337 });
    expect(world.loadChunk(32, -32)).toBe(true); // ~512 blocks out
    expect(world.get(512, 0, -512)).toBe(BLOCK.bedrock);
    expect(world.inBounds(512, WORLD_HEIGHT - 1, -512)).toBe(true);
    expect(world.inBounds(512, WORLD_HEIGHT, -512)).toBe(false);
    const surface = world.surfaceY(512.5, -511.5);
    expect(surface).not.toBeNull();
    expect(surface ?? 0).toBeLessThan(WORLD_HEIGHT);
    expect(world.get(512, WORLD_HEIGHT - 1, -512)).toBe(AIR);
  }, 60_000);
});
