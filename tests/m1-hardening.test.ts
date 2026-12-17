import { expect, test } from 'vitest';

import { BLOCK, blockDef, isKnownBlockId } from '../src/config/blocks';
import { itemDef, RECIPES } from '../src/config/items';
import { Inventory } from '../src/domain/inventory';
import { Player, type PlayerConfig } from '../src/domain/player';
import { raycastVoxel } from '../src/domain/raycast';
import { World } from '../src/domain/world';

test('id lookups never resolve through the prototype chain or coercion', () => {
  expect(itemDef('toString')).toBeUndefined();
  expect(itemDef('constructor')).toBeUndefined();
  expect(blockDef('1' as unknown as number)).toBeUndefined();
  expect(blockDef(1.5)).toBeUndefined();
  expect(isKnownBlockId('1' as unknown as number)).toBe(false);
  expect(isKnownBlockId(BLOCK.grass)).toBe(true);
  const world = new World({ sizeX: 4, sizeY: 4, sizeZ: 4 });
  expect(world.set(0, 0, 0, '1' as unknown as number)).toBe(false);
  expect(world.get(0, 0, 0)).toBe(0);
});

test('non-placeable blocks have no item; recipes are deep-frozen', () => {
  expect(itemDef('block:bedrock')).toBeUndefined();
  expect(itemDef('block:water')).toBeUndefined();
  for (const recipe of RECIPES) {
    expect(Object.isFrozen(recipe)).toBe(true);
    expect(Object.isFrozen(recipe.inputs)).toBe(true);
  }
});

test('craft is atomic when output does not fit or is invalid', () => {
  const inv = new Inventory(1);
  inv.add('block:log', 64);
  expect(inv.craft({ 'block:log': 1 }, 'block:planks', 4)).toBe(false);
  expect(inv.count('block:log')).toBe(64);
  expect(inv.craft({ 'block:log': 1 }, 'toString', 1)).toBe(false);
  expect(inv.count('block:log')).toBe(64);
  const inv2 = new Inventory(2);
  inv2.add('block:log', 1);
  expect(inv2.craft({ 'block:log': 1 }, 'block:planks', 4)).toBe(true);
  expect(inv2.count('block:planks')).toBe(4);
});

test('deserialize rejects/clamps corrupt counts and durability', () => {
  const inv = Inventory.deserialize(
    [
      { itemId: 'block:dirt', count: Infinity },
      { itemId: 'block:dirt', count: 0.5 },
      { itemId: 'block:dirt', count: 9999 },
      { itemId: 'wood-pickaxe', count: 5, durability: NaN },
      { itemId: 'wood-pickaxe', count: 1, durability: 99999 },
      { itemId: 'toString', count: 1 },
    ],
    6,
  );
  expect(inv.slots[0]).toBeNull();
  expect(inv.slots[1]).toBeNull();
  expect(inv.slots[2]?.count).toBe(64);
  expect(inv.slots[3]?.count).toBe(1);
  expect(inv.slots[3]?.durability).toBeUndefined();
  expect(inv.slots[4]?.durability).toBe(120);
  expect(inv.slots[5]).toBeNull();
});

test('raycast with non-finite maxDist or direction returns null, never hangs', () => {
  const world = new World({ sizeX: 4, sizeY: 4, sizeZ: 4 });
  expect(raycastVoxel(world, { x: 0.5, y: 0.5, z: 0.5 }, { x: 1, y: 0, z: 0 }, Infinity)).toBeNull();
  expect(raycastVoxel(world, { x: 0.5, y: 0.5, z: 0.5 }, { x: NaN, y: 0, z: 0 }, 8)).toBeNull();
});

test('world change payloads are frozen', () => {
  const world = new World({ sizeX: 4, sizeY: 4, sizeZ: 4 });
  let seen: readonly unknown[] = [];
  world.onChange((changes) => {
    seen = changes;
  });
  world.set(0, 0, 0, BLOCK.dirt);
  expect(Object.isFrozen(seen)).toBe(true);
  expect(Object.isFrozen(seen[0])).toBe(true);
});

const CFG: PlayerConfig = Object.freeze({
  width: 0.6,
  height: 1.8,
  eye: 1.62,
  speed: 4.5,
  jump: 8.2,
  gravity: 24,
});

test('landing snaps flush to the floor and onGround is stable', () => {
  const player = new Player(CFG, (_x, y, _z) => y < 0);
  player.pos = { x: 0.5, y: 3, z: 0.5 };
  for (let i = 0; i < 180; i++) player.update(1 / 60, { x: 0, z: 0 }, false);
  expect(player.pos.y).toBeCloseTo(0, 6);
  expect(player.onGround).toBe(true);
  for (let i = 0; i < 30; i++) {
    player.update(1 / 60, { x: 0, z: 0 }, false);
    expect(player.onGround).toBe(true);
    expect(player.pos.y).toBeCloseTo(0, 6);
  }
});

test('fly touchdown is not a landing impact', () => {
  const player = new Player(CFG, (_x, y, _z) => y < 0);
  player.pos = { x: 0.5, y: 0.2, z: 0.5 };
  for (let i = 0; i < 60; i++) player.update(1 / 60, { x: 0, z: 0 }, false, { fly: true, downHeld: true });
  expect(player.lastLandingImpact).toBe(0);
  expect(player.onGround).toBe(false);
});

test('deserialize merges overflow stacks instead of truncating', () => {
  const inv = Inventory.deserialize(
    [
      { itemId: 'block:dirt', count: 10 },
      { itemId: 'block:stone', count: 5 },
      { itemId: 'block:dirt', count: 20 },
    ],
    2,
  );
  expect(inv.count('block:dirt')).toBe(30);
  expect(inv.count('block:stone')).toBe(5);
});
