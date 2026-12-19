import { describe, expect, test } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import { WATER_LEVEL, WORLD_HEIGHT } from '../src/config/config';
import { TerrainGenerator, minimumDiamondOre, type TerrainPreset } from '../src/domain/terrain/terrain-generator';
import { World } from '../src/domain/world';

/**
 * Batch 1 worldgen (#19 rivers & lakes, #20 jungle/swamp/savanna).
 * Fixtures are generated once and shared: 96^2 generation is the expensive
 * part, assertions are cheap scans.
 */

const WL = WATER_LEVEL;

function generate(seed: number, preset: TerrainPreset = 'normal', size = 96): { world: World; gen: TerrainGenerator } {
  const world = new World({ sizeX: size, sizeY: WORLD_HEIGHT, sizeZ: size });
  const gen = new TerrainGenerator({ seed, preset, waterLevel: WL, size });
  gen.generate(world);
  return { world, gen };
}

function count(world: World, id: number): number {
  let n = 0;
  for (const v of world.data) if (v === id) n++;
  return n;
}

// 333 is jungle-heavy, 777 is swamp/acacia-heavy (probed 2026-12-18).
const jungleWorld = generate(333);
const swampWorld = generate(777);

describe('batch1 biomes (#20)', () => {
  test('all nine biomes appear across seeds in 96^2 worlds', () => {
    const seen = new Set<string>();
    const totals = new Map<string, number>();
    for (const seed of [111, 222, 333, 444, 555]) {
      const gen = new TerrainGenerator({ seed, preset: 'normal', waterLevel: WL, size: 96 });
      for (let x = 0; x < 96; x += 2) {
        for (let z = 0; z < 96; z += 2) {
          const biome = gen.biomeAt(x, z, WORLD_HEIGHT, 96, 96);
          seen.add(biome);
          totals.set(biome, (totals.get(biome) ?? 0) + 1);
        }
      }
    }
    for (const biome of ['plains', 'forest', 'desert', 'snow', 'beach', 'ocean', 'jungle', 'swamp', 'savanna']) {
      expect([...seen]).toContain(biome);
    }
    // New biomes are real regions, not rounding errors (>1% of columns).
    const columns = 5 * 48 * 48;
    for (const biome of ['jungle', 'swamp', 'savanna']) {
      expect((totals.get(biome) ?? 0) / columns).toBeGreaterThan(0.01);
    }
  });

  test('jungle and acacia trees and swamp mud are placed', () => {
    expect(count(jungleWorld.world, BLOCK.jungleLog)).toBeGreaterThan(100);
    expect(count(jungleWorld.world, BLOCK.jungleLeaves)).toBeGreaterThan(500);
    expect(count(swampWorld.world, BLOCK.acaciaLog)).toBeGreaterThan(20);
    expect(count(swampWorld.world, BLOCK.acaciaLeaves)).toBeGreaterThan(200);
    expect(count(swampWorld.world, BLOCK.mud)).toBeGreaterThan(500);
    // Oak forest/plains trees survive alongside the new species.
    expect(count(jungleWorld.world, BLOCK.log)).toBeGreaterThan(50);
    expect(count(swampWorld.world, BLOCK.log)).toBeGreaterThan(50);
  });

  test('swamp surfaces are mud, savanna mixes sand into grass', () => {
    let swampDry = 0;
    let swampMud = 0;
    let savanna = 0;
    let savannaSand = 0;
    for (const { world, gen } of [jungleWorld, swampWorld]) {
      for (let x = 0; x < 96; x++) {
        for (let z = 0; z < 96; z++) {
          const h = gen.heightAt(x, z, WORLD_HEIGHT, 96, 96);
          const biome = gen.biomeAt(x, z, WORLD_HEIGHT, 96, 96);
          if (biome === 'swamp' && h === WL + 2) {
            swampDry++;
            if (world.get(x, h, z) === BLOCK.mud) swampMud++;
          }
          if (biome === 'savanna' && h > WL + 1) {
            savanna++;
            if (world.get(x, h, z) === BLOCK.sand) savannaSand++;
          }
        }
      }
    }
    expect(swampDry).toBeGreaterThan(50);
    expect(swampMud / swampDry).toBeGreaterThan(0.9); // structures may stamp a few
    expect(savanna).toBeGreaterThan(50);
    expect(savannaSand / savanna).toBeGreaterThan(0.1);
    expect(savannaSand / savanna).toBeLessThan(0.6);
  });

  test('swamp pools dip below water level with mud beds', () => {
    let pools = 0;
    let violations = 0;
    for (const { world, gen } of [jungleWorld, swampWorld]) {
      for (let x = 0; x < 96; x++) {
        for (let z = 0; z < 96; z++) {
          if (gen.biomeAt(x, z, WORLD_HEIGHT, 96, 96) !== 'swamp') continue;
          const h = gen.heightAt(x, z, WORLD_HEIGHT, 96, 96);
          if (h !== WL - 1) continue;
          pools++;
          if (world.get(x, h, z) !== BLOCK.mud) violations++;
          if (world.get(x, WL, z) !== BLOCK.water) violations++;
        }
      }
    }
    expect(pools).toBeGreaterThan(20);
    expect(violations).toBe(0);
  });
});

describe('batch1 rivers & lakes (#19)', () => {
  test('river valleys carry water below surrounding land, sand/clay banks', () => {
    // A valley-water column sits below water level with notably higher
    // land a few blocks away: the signature of the carved river channel
    // (and lake shores), as opposed to a broad ocean basin.
    for (const { world, gen } of [jungleWorld, swampWorld]) {
      let valleyWater = 0;
      let banked = 0;
      let dryValley = 0;
      for (let x = 3; x < 93; x++) {
        for (let z = 3; z < 93; z++) {
          const h = gen.heightAt(x, z, WORLD_HEIGHT, 96, 96);
          if (h >= WL) continue;
          const higher = [
            [3, 0],
            [-3, 0],
            [0, 3],
            [0, -3],
          ].some(([dx, dz]) => gen.heightAt(x + (dx ?? 0), z + (dz ?? 0), WORLD_HEIGHT, 96, 96) > WL + 2);
          if (!higher) continue;
          valleyWater++;
          if (world.get(x, WL, z) !== BLOCK.water) dryValley++;
          const bed = world.get(x, h, z);
          if (bed === BLOCK.sand || bed === BLOCK.clay || bed === BLOCK.mud) banked++;
        }
      }
      expect(valleyWater).toBeGreaterThan(100);
      expect(dryValley).toBe(0);
      expect(banked / valleyWater).toBeGreaterThan(0.85);
    }
  });

  test('inland lake depressions occur across seeds', () => {
    // Interior columns below water level (lakes, river channels, swamp
    // pools and basins) are plentiful in every probed seed.
    for (const seed of [42, 1337, 2024]) {
      const gen = new TerrainGenerator({ seed, preset: 'normal', waterLevel: WL, size: 96 });
      let inlandWater = 0;
      for (let x = 4; x < 92; x++) {
        for (let z = 4; z < 92; z++) {
          if (gen.heightAt(x, z, WORLD_HEIGHT, 96, 96) < WL) inlandWater++;
        }
      }
      expect(inlandWater).toBeGreaterThan(200);
    }
  });

  test('heightAt agrees with the generated surface in river country', () => {
    const { world, gen } = swampWorld;
    let violations = 0;
    for (let x = 0; x < 96; x++) {
      for (let z = 0; z < 96; z++) {
        const h = gen.heightAt(x, z, WORLD_HEIGHT, 96, 96);
        if (world.get(x, h, z) === AIR) violations++;
        if (h < WL && world.get(x, WL, z) !== BLOCK.water) violations++;
      }
    }
    expect(violations).toBe(0);
  });
});

describe('batch1 worldgen invariants', () => {
  test('determinism preserved; different seeds differ', () => {
    const a = generate(2024, 'normal', 48).world;
    const b = generate(2024, 'normal', 48).world;
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect(Array.from(generate(2025, 'normal', 48).world.data)).not.toEqual(Array.from(a.data));
  }, 60_000);

  test('flat preset unchanged: no rivers, lakes or new-biome blocks', () => {
    const { world, gen } = generate(42, 'flat', 48);
    expect(count(world, BLOCK.water)).toBe(0);
    expect(count(world, BLOCK.mud)).toBe(0);
    expect(count(world, BLOCK.jungleLog)).toBe(0);
    expect(count(world, BLOCK.acaciaLog)).toBe(0);
    expect(gen.biomeAt(10, 10, WORLD_HEIGHT, 48, 48)).toBe('plains');
    expect(gen.heightAt(10, 10, WORLD_HEIGHT, 48, 48)).toBe(WL + 1);
  });

  test('spawn stays safe and diamond floor holds with new biomes', () => {
    for (const seed of [111, 333, 777]) {
      const { world, gen } = generate(seed, 'normal', 48);
      const spawn = gen.spawnPoint(world);
      const ground = world.get(Math.floor(spawn.x), spawn.y - 1, Math.floor(spawn.z));
      expect(ground).not.toBe(AIR);
      expect(ground).not.toBe(BLOCK.water);
      expect(ground).not.toBe(BLOCK.leaves);
      expect(ground).not.toBe(BLOCK.jungleLeaves);
      expect(ground).not.toBe(BLOCK.acaciaLeaves);
      expect(spawn.y - 1).toBeGreaterThan(WL);
      expect(count(world, BLOCK.diamondOre)).toBeGreaterThanOrEqual(minimumDiamondOre(48, 48));
    }
  });
});
