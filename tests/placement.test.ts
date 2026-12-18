import { expect, test } from 'vitest';

import { BLOCK, BLOCKS } from '../src/config/blocks';
import { CONFIG } from '../src/config/config';
import { GAME_MODE_POLICY } from '../src/config/game-mode';
import { itemDef } from '../src/config/items';
import { bodyOverlapsBlock, type BodyDimensions } from '../src/domain/aabb';
import { canCollectDrop } from '../src/domain/harvest';
import { planPlacement, type PlacementInput } from '../src/domain/placement';
import { lookDirection, raycastVoxel, type RaycastHit } from '../src/domain/raycast';
import { World } from '../src/domain/world';

function defOf(id: number) {
  const def = BLOCKS[id];
  if (!def) throw new Error(`missing block def ${id}`);
  return def;
}

const hit: RaycastHit = { x: 10, y: 12, z: 10, nx: 0, ny: 1, nz: 0, blockId: BLOCK.grass, distance: 2 };

function input(overrides: Partial<PlacementInput> = {}): PlacementInput {
  return {
    itemId: 'block:dirt',
    item: itemDef('block:dirt'),
    policy: GAME_MODE_POLICY.creative,
    ownedCount: 0,
    hit,
    existing: 0,
    destinationInBounds: true,
    overlapsPlayer: false,
    ...overrides,
  };
}

test('creative places on the hit face without consuming, even with 0 owned', () => {
  expect(planPlacement(input())).toEqual({ ok: true, x: 10, y: 13, z: 10, blockId: BLOCK.dirt, consume: false });
});

test('survival places and consumes when stocked; out-of-stock is a named reason, not silence', () => {
  expect(planPlacement(input({ policy: GAME_MODE_POLICY.survival, ownedCount: 3 }))).toMatchObject({
    ok: true,
    consume: true,
  });
  expect(planPlacement(input({ policy: GAME_MODE_POLICY.survival, ownedCount: 0 }))).toEqual({
    ok: false,
    reason: 'out-of-stock',
  });
});

test('every silent failure mode now has a reason', () => {
  expect(planPlacement(input({ itemId: null, item: undefined }))).toEqual({ ok: false, reason: 'no-item' });
  expect(planPlacement(input({ itemId: 'stick', item: itemDef('stick') }))).toEqual({
    ok: false,
    reason: 'not-placeable',
  });
  expect(planPlacement(input({ itemId: 'apple', item: itemDef('apple') }))).toEqual({ ok: false, reason: 'food' });
  expect(planPlacement(input({ hit: null }))).toEqual({ ok: false, reason: 'no-target' });
  expect(planPlacement(input({ hit: { ...hit, nx: 0, ny: 0, nz: 0 } }))).toEqual({
    ok: false,
    reason: 'no-target',
  });
  expect(planPlacement(input({ destinationInBounds: false }))).toEqual({ ok: false, reason: 'out-of-bounds' });
  expect(planPlacement(input({ existing: BLOCK.stone }))).toEqual({ ok: false, reason: 'blocked' });
  expect(planPlacement(input({ overlapsPlayer: true }))).toEqual({ ok: false, reason: 'too-close' });
});

test('water and flowers can be replaced; non-solid torch can be placed at the player', () => {
  expect(planPlacement(input({ existing: BLOCK.water }))).toMatchObject({ ok: true });
  expect(planPlacement(input({ existing: BLOCK.flower }))).toMatchObject({ ok: true });
  expect(
    planPlacement(input({ itemId: 'block:torch', item: itemDef('block:torch'), overlapsPlayer: true })),
  ).toMatchObject({ ok: true, blockId: BLOCK.torch });
});

test('lookDirection matches movement basis and raycast aim (no stale camera)', () => {
  expect(lookDirection(0, 0)).toEqual({ x: -0, y: 0, z: -1 });
  const down = lookDirection(0, -Math.PI / 2);
  expect(down.y).toBeCloseTo(-1);
  const world = new World({ sizeX: 16, sizeY: 16, sizeZ: 16 });
  world.set(8, 7, 7, BLOCK.grass);
  const aimed = raycastVoxel(world, { x: 8.5, y: 9.62, z: 8.5 }, lookDirection(0, -0.9), 6);
  expect(aimed).toMatchObject({ x: 8, y: 7, z: 7, ny: 1 });
  // The planned destination is the cell above the ground block.
  expect(planPlacement(input({ hit: aimed }))).toMatchObject({ ok: true, x: 8, y: 8, z: 7 });
});

test('survival hand-breaking common blocks collects drops; stone still needs a pickaxe', () => {
  // Regression chain: hand-broken grass/dirt/sand/log used to drop nothing,
  // so the survival hotbar stayed at 0 and placing never became possible.
  const hand = itemDef('block:grass');
  for (const id of [BLOCK.grass, BLOCK.dirt, BLOCK.sand, BLOCK.log, BLOCK.planks]) {
    expect(canCollectDrop(defOf(id), hand)).toBe(true);
  }
  const stone = defOf(BLOCK.stone);
  expect(canCollectDrop(stone, hand)).toBe(false);
  expect(canCollectDrop(stone, undefined)).toBe(false);
  expect(canCollectDrop(stone, itemDef('wood-pickaxe'))).toBe(true);
  // No drop defined: never collects, even with a tool.
  expect(canCollectDrop(defOf(BLOCK.glass), itemDef('wood-pickaxe'))).toBe(false);
});

// Screenshot geometry 2026-12-19: player feet (-8.5, 10, 8.5), floor
// (-9, 10, 8); body 0.6 wide x 1.8 tall spans x [-8.8, -8.2], y [10, 11.8].
const PLAYER_DIMS: BodyDimensions = {
  widthBlocks: CONFIG.player.width,
  heightBlocks: CONFIG.player.height,
};
const PLAYER_POS = { x: -8.5, y: 10, z: 8.5 };

test('body overlap at negative coords: own cells intersect, adjacent cells do not', () => {
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -9, 10, 8)).toBe(true);
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -9, 11, 8)).toBe(true);
  // One cell east/west/north/south, above the head, below the feet: clear.
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -8, 11, 8)).toBe(false);
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -10, 11, 8)).toBe(false);
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -9, 11, 7)).toBe(false);
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -9, 11, 9)).toBe(false);
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -9, 12, 8)).toBe(false);
  expect(bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, -9, 9, 8)).toBe(false);
  // Flush contact is not overlap: body edge exactly on the cell boundary.
  expect(bodyOverlapsBlock(PLAYER_DIMS, { ...PLAYER_POS, x: -8.3 }, -8, 11, 8)).toBe(false);
});

test('placement at negative coords: adjacent-but-clear succeeds, intersecting rejects too-close', () => {
  // Aim east at sand two cells away: destination (-8, 11, 8) is beside the
  // body (x from -8) and must place, not toast "too close".
  const clearHit: RaycastHit = { x: -7, y: 11, z: 8, nx: -1, ny: 0, nz: 0, blockId: BLOCK.sand, distance: 1.5 };
  const clearDest = { x: clearHit.x + clearHit.nx, y: clearHit.y + clearHit.ny, z: clearHit.z + clearHit.nz };
  expect(
    planPlacement(
      input({
        hit: clearHit,
        overlapsPlayer: bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, clearDest.x, clearDest.y, clearDest.z),
      }),
    ),
  ).toMatchObject({ ok: true, x: -8, y: 11, z: 8 });
  // Aim east at sand one cell away: destination (-9, 11, 8) is the head
  // cell, so too-close is geometrically correct there.
  const closeHit: RaycastHit = { x: -8, y: 11, z: 8, nx: -1, ny: 0, nz: 0, blockId: BLOCK.sand, distance: 0.5 };
  const closeDest = { x: closeHit.x + closeHit.nx, y: closeHit.y + closeHit.ny, z: closeHit.z + closeHit.nz };
  expect(
    planPlacement(
      input({
        hit: closeHit,
        overlapsPlayer: bodyOverlapsBlock(PLAYER_DIMS, PLAYER_POS, closeDest.x, closeDest.y, closeDest.z),
      }),
    ),
  ).toEqual({ ok: false, reason: 'too-close' });
});
