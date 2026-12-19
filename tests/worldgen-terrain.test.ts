import { describe, expect, test } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import { WATER_LEVEL, WORLD_HEIGHT } from '../src/config/config';
import { Lattice3, fbm2, hash3, noise3 } from '../src/domain/terrain/hash';
import { TerrainGenerator, type TerrainPreset } from '../src/domain/terrain/terrain-generator';
import { diamondMaxY } from '../src/domain/terrain/tuning';
import { World } from '../src/domain/world';

const WL = WATER_LEVEL;

function generate(seed: number, preset: TerrainPreset = 'normal', size = 48): { world: World; gen: TerrainGenerator } {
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

function maxHeight(preset: TerrainPreset): number {
  const gen = new TerrainGenerator({ seed: 1337, preset, waterLevel: WL, size: 72 });
  let max = 0;
  for (let x = 0; x < 72; x++)
    for (let z = 0; z < 72; z++) max = Math.max(max, gen.heightAt(x, z, WORLD_HEIGHT, 72, 72));
  return max;
}

describe('hash/noise primitives', () => {
  test('hash3 seeded differs from unseeded and is deterministic', () => {
    expect(hash3(1, 2, 3)).toBe(hash3(1, 2, 3));
    expect(hash3(1, 2, 3, 42)).toBe(hash3(1, 2, 3, 42));
    expect(hash3(1, 2, 3, 42)).not.toBe(hash3(1, 2, 3));
    expect(hash3(1, 2, 3, 0)).toBe(hash3(1, 2, 3)); // renderer jitter unchanged
  });

  test('noise3/fbm2/Lattice3 stay in [0, 1] and lattice is smooth', () => {
    const lattice = new Lattice3({ seed: 7, spacing: 4, sizeX: 48, sizeY: 40, sizeZ: 48 });
    for (let x = 0; x < 48; x += 5) {
      for (let y = 0; y < 40; y += 7) {
        const v = lattice.sample(x, y, x);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(noise3(x * 0.3, y * 0.3, x * 0.2, 7)).toBeGreaterThanOrEqual(0);
        expect(noise3(x * 0.3, y * 0.3, x * 0.2, 7)).toBeLessThanOrEqual(1);
      }
    }
    expect(Math.abs(lattice.sample(10, 10, 10) - lattice.sample(11, 10, 10))).toBeLessThan(0.35);
    const f = fbm2(3, 9, 7, [
      { freq: 0.05, amp: 0.6 },
      { freq: 0.2, amp: 0.4 },
    ]);
    expect(f).toBeGreaterThanOrEqual(0);
    expect(f).toBeLessThanOrEqual(1);
  });
});

describe('TerrainGenerator v2', () => {
  test('deterministic for same seed+preset, different seeds/presets differ', () => {
    const a = generate(1337).world;
    const b = generate(1337).world;
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect(Array.from(generate(1338).world.data)).not.toEqual(Array.from(a.data));
    expect(Array.from(generate(1337, 'mountains').world.data)).not.toEqual(Array.from(a.data));
    // Bare-seed constructor (v1 call sites) still works.
    const legacy = new World({ sizeX: 24, sizeY: WORLD_HEIGHT, sizeZ: 24 });
    new TerrainGenerator(1337).generate(legacy);
    expect(count(legacy, BLOCK.bedrock)).toBeGreaterThan(0);
  }, 60_000);

  test('bedrock floor, layered columns, water fill and sandy beaches', () => {
    const { world, gen } = generate(1337, 'normal', 72);
    let violations = 0;
    for (let x = 0; x < 72; x++) {
      for (let z = 0; z < 72; z++) {
        if (world.get(x, 0, z) !== BLOCK.bedrock) violations++;
        const h = gen.heightAt(x, z, WORLD_HEIGHT, 72, 72);
        if (h < 3 || h > WORLD_HEIGHT - 8) violations++;
        if (world.get(x, h, z) === AIR) violations++; // surface never carved away
        if (h < WL && world.get(x, WL, z) !== BLOCK.water) violations++; // filled to waterLevel
      }
    }
    expect(violations).toBe(0);
    expect(count(world, BLOCK.water)).toBeGreaterThan(0);
    expect(count(world, BLOCK.sand)).toBeGreaterThan(0);
    expect(count(world, BLOCK.clay)).toBeGreaterThan(0); // beach/water-floor clay
    // Most beach-height columns are sand-surfaced (structures may stamp a few).
    let beach = 0;
    let sandy = 0;
    for (let x = 0; x < 72; x++) {
      for (let z = 0; z < 72; z++) {
        const h = gen.heightAt(x, z, WORLD_HEIGHT, 72, 72);
        if (h === WL || h === WL + 1) {
          beach++;
          if (world.get(x, h, z) === BLOCK.sand) sandy++;
        }
      }
    }
    expect(beach).toBeGreaterThan(0);
    expect(sandy / beach).toBeGreaterThan(0.85);
  });

  test('trees, flowers, ores, caves and structures are present (96^2)', () => {
    const { world, gen } = generate(1337, 'normal', 96);
    expect(count(world, BLOCK.log)).toBeGreaterThan(100);
    expect(count(world, BLOCK.leaves)).toBeGreaterThan(500);
    expect(count(world, BLOCK.flower)).toBeGreaterThan(0);
    expect(count(world, BLOCK.snow)).toBeGreaterThan(0);
    // Structures: 2 at this size, each with a torch and planks/cobble stamp.
    expect(count(world, BLOCK.torch)).toBeGreaterThanOrEqual(2);
    expect(count(world, BLOCK.planks)).toBeGreaterThanOrEqual(25);
    expect(count(world, BLOCK.cobble)).toBeGreaterThan(20);

    const coal = count(world, BLOCK.coalOre);
    const iron = count(world, BLOCK.ironOre);
    const gold = count(world, BLOCK.goldOre);
    const diamond = count(world, BLOCK.diamondOre);
    expect(coal).toBeGreaterThan(iron);
    expect(iron).toBeGreaterThan(gold);
    expect(gold).toBeGreaterThan(diamond);
    expect(diamond).toBeGreaterThan(0);

    // Depth bands + cave volume, scanned directly.
    let caveAir = 0;
    let underground = 0;
    let violations = 0;
    for (let x = 0; x < 96; x++) {
      for (let z = 0; z < 96; z++) {
        const h = gen.heightAt(x, z, WORLD_HEIGHT, 96, 96);
        for (let y = 0; y < WORLD_HEIGHT; y++) {
          const id = world.get(x, y, z);
          if (id === BLOCK.diamondOre && y > diamondMaxY(WORLD_HEIGHT)) violations++; // depth band
          if (h > WL && y >= 2 && y <= h - 3) {
            underground++;
            if (id === AIR) caveAir++;
          }
          if (y <= 1 && id === AIR) violations++; // caves never breach the floor
        }
      }
    }
    expect(violations).toBe(0);
    const caveFraction = caveAir / underground;
    expect(caveFraction).toBeGreaterThan(0.01);
    expect(caveFraction).toBeLessThan(0.12);
  }, 60_000);

  test('flat preset is a clean plot with starter resources (no survival soft-lock)', () => {
    const { world, gen } = generate(42, 'flat', 48);
    const h = gen.heightAt(10, 10, WORLD_HEIGHT, 48, 48);
    expect(h).toBe(WL + 1);
    // Surface stays uniformly flat grass over dirt (grove/flowers sit on top).
    for (let x = 0; x < 48; x++) {
      for (let z = 0; z < 48; z++) {
        expect(world.get(x, h, z)).toBe(BLOCK.grass);
        expect(world.get(x, h - 1, z)).toBe(BLOCK.dirt);
      }
    }
    expect(count(world, BLOCK.water)).toBe(0);
    expect(count(world, BLOCK.torch)).toBe(0);
    // Starter grove: wood + leaves (apples) so survival progression can start.
    expect(count(world, BLOCK.log)).toBeGreaterThanOrEqual(20);
    expect(count(world, BLOCK.leaves)).toBeGreaterThan(50);
    expect(count(world, BLOCK.flower)).toBeGreaterThan(0);
    // Underground progression: coal/iron/diamond all present in flat.
    expect(count(world, BLOCK.coalOre)).toBeGreaterThan(0);
    expect(count(world, BLOCK.ironOre)).toBeGreaterThan(0);
    expect(count(world, BLOCK.diamondOre)).toBeGreaterThanOrEqual(6);
    expect(gen.biomeAt(5, 5, WORLD_HEIGHT, 48, 48)).toBe('plains');
    // Spawn column itself stays clear of the grove.
    const spawn = gen.spawnPoint(world);
    expect(world.get(Math.floor(spawn.x), spawn.y, Math.floor(spawn.z))).toBe(AIR);
  });

  test('island preset has an ocean border and dry centre', () => {
    const { world, gen } = generate(1337, 'island', 48);
    for (let i = 0; i < 48; i++) {
      for (const [x, z] of [
        [i, 0],
        [i, 47],
        [0, i],
        [47, i],
      ] as const) {
        expect(gen.heightAt(x, z, WORLD_HEIGHT, 48, 48)).toBeLessThan(WL);
        expect(world.get(x, WL, z)).toBe(BLOCK.water);
      }
    }
    expect(gen.heightAt(24, 24, WORLD_HEIGHT, 48, 48)).toBeGreaterThan(WL);
    expect(count(world, BLOCK.water)).toBeGreaterThan(1000);
  });

  test('mountains are taller than normal with snow caps', () => {
    expect(maxHeight('mountains')).toBeGreaterThan(maxHeight('normal'));
    // Theoretical mountains maximum: waterLevel + 4 + 18 + 20 = 68 < 96.
    expect(maxHeight('mountains')).toBeLessThanOrEqual(WL + 42);
    const { world } = generate(1337, 'mountains', 72);
    let snowHigh = 0;
    for (let x = 0; x < 72; x++) {
      for (let z = 0; z < 72; z++) {
        for (let y = WL + 10; y < WORLD_HEIGHT; y++) if (world.get(x, y, z) === BLOCK.snow) snowHigh++;
      }
    }
    expect(snowHigh).toBeGreaterThan(0);
  });

  test('all main biomes appear across seeds', () => {
    const seen = new Set<string>();
    for (const seed of [111, 222, 333, 444, 555]) {
      const gen = new TerrainGenerator({ seed, preset: 'normal', waterLevel: WL, size: 96 });
      for (let x = 0; x < 96; x += 2) {
        for (let z = 0; z < 96; z += 2) seen.add(gen.biomeAt(x, z, WORLD_HEIGHT, 96, 96));
      }
    }
    for (const biome of ['plains', 'forest', 'desert', 'snow', 'beach', 'ocean']) {
      expect(seen.has(biome)).toBe(true);
    }
  });

  test('regeneration clears stale player blocks', () => {
    const { world, gen } = generate(1337, 'normal', 48);
    const before = Array.from(world.data);
    world.set(24, WORLD_HEIGHT - 6, 24, BLOCK.brick);
    world.set(24, WORLD_HEIGHT - 5, 24, BLOCK.brick);
    gen.generate(world);
    expect(Array.from(world.data)).toEqual(before);
    // Regen into a different preset equals a fresh world of that preset.
    new TerrainGenerator({ seed: 9, preset: 'flat', waterLevel: WL, size: 48 }).generate(world);
    expect(Array.from(world.data)).toEqual(Array.from(generate(9, 'flat', 48).world.data));
  }, 60_000);

  test('spawn is safe across seeds, presets and sizes', () => {
    const presets: TerrainPreset[] = ['normal', 'flat', 'island', 'mountains'];
    for (const preset of presets) {
      for (const seed of [1, 42, 1337, 777, 2024]) {
        const { world, gen } = generate(seed, preset, 48);
        const spawn = gen.spawnPoint(world);
        const gx = Math.floor(spawn.x);
        const gz = Math.floor(spawn.z);
        const ground = world.get(gx, spawn.y - 1, gz);
        expect(ground).not.toBe(AIR);
        expect(ground).not.toBe(BLOCK.water);
        expect(ground).not.toBe(BLOCK.leaves);
        expect(spawn.y - 1).toBeGreaterThan(WL);
        for (const y of [spawn.y, spawn.y + 1]) {
          const id = world.get(gx, y, gz);
          expect(id === AIR || id === BLOCK.flower).toBe(true);
        }
        expect(world.get(gx, spawn.y - 2, gz)).not.toBe(AIR); // solid below, no cave mouth
      }
    }
    const big = generate(42, 'normal', 96);
    const spawn = big.gen.spawnPoint(big.world);
    expect(big.world.get(Math.floor(spawn.x), spawn.y - 1, Math.floor(spawn.z))).not.toBe(BLOCK.water);
  }, 30_000);

  test('generation of 96^2x96 completes in a few seconds', () => {
    // 2.4x the voxels of the old 40-tall world, plus a frozen change
    // object per flushed voxel in World.set; measured ~1-2.5s.
    const world = new World({ sizeX: 96, sizeY: WORLD_HEIGHT, sizeZ: 96 });
    const gen = new TerrainGenerator({ seed: 1337, preset: 'normal', waterLevel: WL, size: 96 });
    const start = performance.now();
    gen.generate(world);
    expect(performance.now() - start).toBeLessThan(4000);
  });
});
