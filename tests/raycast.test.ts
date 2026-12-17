import { expect, test } from 'vitest';

import { raycastVoxel } from '../src/domain/raycast';
import { World } from '../src/domain/world';

function makeWorld(): World {
  const w = new World({ sizeX: 8, sizeY: 8, sizeZ: 8 });
  w.set(1, 1, 1, 3);
  return w;
}

test('ray hits nearest block along +x with -x normal', () => {
  const hit = raycastVoxel(makeWorld(), { x: 0.5, y: 1.5, z: 1.5 }, { x: 1, y: 0, z: 0 }, 6);
  expect(hit).toMatchObject({ x: 1, y: 1, z: 1, nx: -1, ny: 0, nz: 0 });
});

test('ray hits from -x direction with +x normal', () => {
  const hit = raycastVoxel(makeWorld(), { x: 3.5, y: 1.5, z: 1.5 }, { x: -1, y: 0, z: 0 }, 6);
  expect(hit).toMatchObject({ x: 1, y: 1, z: 1, nx: 1, ny: 0, nz: 0 });
});

test('ray from above hits top face (ny = 1)', () => {
  const hit = raycastVoxel(makeWorld(), { x: 1.5, y: 5.5, z: 1.5 }, { x: 0, y: -1, z: 0 }, 6);
  expect(hit).toMatchObject({ x: 1, y: 1, z: 1, nx: 0, ny: 1, nz: 0 });
});

test('ray misses when nothing along the path', () => {
  const hit = raycastVoxel(makeWorld(), { x: 0.5, y: 1.5, z: 1.5 }, { x: 0, y: 1, z: 0 }, 6);
  expect(hit).toBeNull();
});

test('ray respects max distance', () => {
  const hit = raycastVoxel(makeWorld(), { x: 0.5, y: 1.5, z: 1.5 }, { x: 1, y: 0, z: 0 }, 0.25);
  expect(hit).toBeNull();
});
