import { expect, test } from 'vitest';

import { AIR, BLOCK } from '../src/config/blocks';
import type { IBlockSource } from '../src/domain/contracts';
import { lookDirection, raycastVoxel } from '../src/domain/raycast';
import { World } from '../src/domain/world';

/** Sparse unbounded source (chunked-world-like: negative coords valid). */
function sparseSource(cells: Readonly<Record<string, number>>): IBlockSource {
  return {
    get: (x, y, z) => cells[`${x},${y},${z}`] ?? AIR,
    inBounds: () => true,
  };
}

// Screenshot geometry 2026-12-19: player floor (-9, 10, 8), eye 1.62 up.
const EYE = { x: -8.5, y: 11.62, z: 8.5 };
const REACH_BLOCKS = 6;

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

test('sky at negative coords yields no hit, so no target label', () => {
  // NE then SE, the two screenshot facings: empty logic world, no target.
  for (const yawRadians of [-Math.PI / 4, (-3 * Math.PI) / 4]) {
    const hit = raycastVoxel(sparseSource({}), EYE, lookDirection(yawRadians, 0), REACH_BLOCKS);
    expect(hit).toBeNull();
  }
});

test('eye inside a sand cell does not report that cell as the crosshair target', () => {
  // Regression: origin-cell hit labelled "Sand" in every direction while
  // the crosshair showed sky (the containing block is backface-culled).
  const source = sparseSource({ '-9,11,8': BLOCK.sand });
  for (const yawRadians of [-Math.PI / 4, (-3 * Math.PI) / 4, 0, Math.PI]) {
    const hit = raycastVoxel(source, EYE, lookDirection(yawRadians, 0), REACH_BLOCKS);
    expect(hit).toBeNull();
  }
});

test('eye inside a block still hits the first block beyond it, with a face normal', () => {
  const source = sparseSource({ '-9,11,8': BLOCK.sand, '-9,11,6': BLOCK.stone });
  const hit = raycastVoxel(source, EYE, lookDirection(0, 0), REACH_BLOCKS);
  expect(hit).toMatchObject({ x: -9, y: 11, z: 6, nx: 0, ny: 0, nz: 1, blockId: BLOCK.stone });
});

test('exact diagonal ray does not hit side cells it only touches at a corner point', () => {
  // NE from EYE passes through corner (-8, 8): north/east cells are grazed
  // at a point, never entered; only the diagonal cell is really crossed.
  const northOnly = sparseSource({ '-9,11,7': BLOCK.sand });
  const eastOnly = sparseSource({ '-8,11,8': BLOCK.sand });
  const diagonalOnly = sparseSource({ '-8,11,7': BLOCK.sand });
  const direction = lookDirection(-Math.PI / 4, 0);
  expect(raycastVoxel(northOnly, EYE, direction, REACH_BLOCKS)).toBeNull();
  expect(raycastVoxel(eastOnly, EYE, direction, REACH_BLOCKS)).toBeNull();
  expect(raycastVoxel(diagonalOnly, EYE, direction, REACH_BLOCKS)).toMatchObject({
    x: -8,
    y: 11,
    z: 7,
    blockId: BLOCK.sand,
  });
});
