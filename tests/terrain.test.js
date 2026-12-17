import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/domain/world.js';
import { TerrainGenerator } from '../src/domain/terrain/terrain-generator.js';

const DIMS = { sizeX: 24, sizeY: 40, sizeZ: 24 };

function generate(seed) {
  const w = new World(DIMS);
  new TerrainGenerator(seed).generate(w);
  return w;
}

test('terrain is deterministic for a fixed seed', () => {
  const a = generate(1337);
  const b = generate(1337);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
});

test('different seeds produce different worlds', () => {
  const a = generate(1337);
  const b = generate(1338);
  assert.notDeepEqual(Array.from(a.data), Array.from(b.data));
});

test('columns are layered: stone base, grass surface, air above', () => {
  const w = generate(1337);
  const gen = new TerrainGenerator(1337);
  for (const [x, z] of [[0, 0], [5, 11], [23, 23]]) {
    const h = gen.heightAt(x, z, DIMS.sizeY);
    assert.ok(h >= 6 && h <= DIMS.sizeY - 6, `height ${h} in range`);
    assert.equal(w.get(x, 0, z), 3, 'bedrock/stone at y=0');
    assert.equal(w.get(x, h, z), 1, 'grass on the surface');
    if (h + 1 < DIMS.sizeY) assert.equal(w.get(x, h + 1, z), 0, 'air above the surface');
  }
});

test('every generated column has a solid surface to spawn on', () => {
  const w = generate(1337);
  const gen = new TerrainGenerator(1337);
  for (let x = 0; x < DIMS.sizeX; x += 7) {
    for (let z = 0; z < DIMS.sizeZ; z += 7) {
      const h = gen.heightAt(x, z, DIMS.sizeY);
      assert.notEqual(w.get(x, h, z), 0);
    }
  }
});
