import { expect, test } from 'vitest';

import { TerrainGenerator } from '../src/domain/terrain/terrain-generator';
import { World } from '../src/domain/world';

const DIMS = { sizeX: 24, sizeY: 40, sizeZ: 24 } as const;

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
    expect(h, `height ${h} in range`).toBeGreaterThanOrEqual(6);
    expect(h, `height ${h} in range`).toBeLessThanOrEqual(DIMS.sizeY - 6);
    expect(w.get(x, 0, z), 'bedrock at y=0').toBe(20);
    // Surface block depends on biome (grass/sand/snow/...), never air/water.
    expect([1, 3, 5, 10, 13, 21, 40]).toContain(w.get(x, h, z));
    // h <= sizeY - 6 (asserted above), so h + 1 is always in bounds.
    expect(w.get(x, h + 1, z), 'air above the surface').toBe(0);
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
