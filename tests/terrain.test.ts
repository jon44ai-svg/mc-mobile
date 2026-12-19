import { expect, test } from 'vitest';

import { BLOCK } from '../src/config/blocks';
import { WATER_LEVEL, WORLD_HEIGHT } from '../src/config/config';
import { TerrainGenerator } from '../src/domain/terrain/terrain-generator';
import { World } from '../src/domain/world';

const DIMS = { sizeX: 24, sizeY: WORLD_HEIGHT, sizeZ: 24 } as const;

function generate(seed: number): World {
  const w = new World(DIMS);
  new TerrainGenerator(seed).generate(w);
  return w;
}

test('terrain is deterministic for a fixed seed', () => {
  const a = generate(1337);
  const b = generate(1337);
  expect(Array.from(a.data)).toEqual(Array.from(b.data));
});

test('different seeds produce different worlds', () => {
  const a = generate(1337);
  const b = generate(1338);
  expect(Array.from(a.data)).not.toEqual(Array.from(b.data));
});

test('columns are layered: bedrock base, biome surface, air above', () => {
  const w = generate(1337);
  const gen = new TerrainGenerator(1337);
  const columns: readonly (readonly [number, number])[] = [
    [0, 0],
    [5, 11],
    [23, 23],
  ];
  for (const [x, z] of columns) {
    const h = gen.heightAt(x, z, DIMS.sizeY);
    // Normal surface sits around y=32 (water level 26) in the 96-tall world.
    expect(h, `height ${h} in range`).toBeGreaterThan(WATER_LEVEL - 13);
    expect(h, `height ${h} in range`).toBeLessThanOrEqual(DIMS.sizeY - 8);
    expect(w.get(x, 0, z), 'bedrock at y=0').toBe(BLOCK.bedrock);
    // Surface block depends on biome (grass/sand/snow/...), never air/water.
    expect([BLOCK.grass, BLOCK.sand, BLOCK.snow, BLOCK.stone, BLOCK.gravel, BLOCK.mud, BLOCK.clay]).toContain(
      w.get(x, h, z),
    );
    // Above the surface is air or decor/tree growth, never terrain/water.
    expect(w.get(x, h + 1, z)).not.toBe(BLOCK.water);
    expect(w.get(x, h + 1, z)).not.toBe(BLOCK.stone);
  }
});

test('every generated column has a solid surface to spawn on', () => {
  const w = generate(1337);
  const gen = new TerrainGenerator(1337);
  for (let x = 0; x < DIMS.sizeX; x += 7) {
    for (let z = 0; z < DIMS.sizeZ; z += 7) {
      const h = gen.heightAt(x, z, DIMS.sizeY);
      expect(w.get(x, h, z)).not.toBe(0);
    }
  }
});
