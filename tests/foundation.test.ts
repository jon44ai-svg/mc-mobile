import { expect, test } from 'vitest';

import { BLOCK, BLOCKS, HOTBAR_IDS, PLACEABLE_IDS } from '../src/config/blocks';
import { CONFIG } from '../src/config/config';
import { ITEMS, RECIPES } from '../src/config/items';
import { WorldClock } from '../src/domain/clock';
import { Inventory } from '../src/domain/inventory';
import { Player } from '../src/domain/player';
import { Rng } from '../src/domain/rng';
import { Vitals } from '../src/domain/vitals';
import { World } from '../src/domain/world';

test('block registry metadata is complete and hotbar ids exist', () => {
  for (const id of HOTBAR_IDS) expect(BLOCKS[id]?.placeable).toBe(true);
  for (const id of PLACEABLE_IDS) expect(BLOCKS[id]).toBeDefined();
  expect(BLOCKS[BLOCK.bedrock]?.hardness).toBe(Infinity);
  expect(BLOCKS[BLOCK.water]?.solid).toBe(false);
  expect(BLOCKS[BLOCK.glass]?.transparency).toBe('translucent');
});

test('recipes reference real items', () => {
  for (const recipe of RECIPES) {
    expect(ITEMS[recipe.output]).toBeDefined();
    for (const input of Object.keys(recipe.inputs)) expect(ITEMS[input]).toBeDefined();
  }
});

test('config is deep-frozen', () => {
  expect(Object.isFrozen(CONFIG)).toBe(true);
  expect(Object.isFrozen(CONFIG.world)).toBe(true);
  expect(() => {
    (CONFIG.world as { seed: number }).seed = 999;
  }).toThrow(/read only|Cannot assign/);
});

test('world validates ids/coords and reports change payloads', () => {
  const w = new World({ sizeX: 4, sizeY: 4, sizeZ: 4 });
  const seen: unknown[] = [];
  w.onChange((changes) => seen.push(...changes));
  expect(w.set(1, 1, 1, 99)).toBe(false);
  expect(w.set(1, 1, 1, -1)).toBe(false);
  expect(w.set(0.5, 1, 1, 1)).toBe(false);
  expect(w.get(1, 1, 1)).toBe(0);
  expect(w.set(1, 1, 1, BLOCK.stone)).toBe(true);
  expect(seen).toEqual([{ x: 1, y: 1, z: 1, prev: 0, next: BLOCK.stone }]);
});

test('world transact batches and listener errors are isolated', () => {
  const w = new World({ sizeX: 4, sizeY: 4, sizeZ: 4 });
  let calls = 0;
  w.onChange(() => {
    throw new Error('boom');
  });
  w.onChange(() => calls++);
  w.transact(() => {
    w.set(0, 0, 0, 1);
    w.set(1, 0, 0, 2);
  });
  expect(calls).toBe(1);
  expect(w.get(1, 0, 0)).toBe(2);
});

const oneStep = (x: number, y: number): boolean => y < 0 || (x >= 2 && y === 0);
const twoStep = (x: number, y: number): boolean => y < 0 || (x >= 2 && y <= 1);

test('player auto-steps one block but not two', () => {
  const p = new Player({ ...CONFIG.player }, oneStep);
  p.pos = { x: 0.5, y: 0, z: 0.5 };
  p.yaw = 0;
  p.onGround = true;
  for (let i = 0; i < 90; i++) p.update(1 / 60, { x: 1, z: 0 }, false);
  expect(p.pos.x).toBeGreaterThan(2.2);
  expect(p.pos.y).toBeGreaterThan(0.9);

  const q = new Player({ ...CONFIG.player }, twoStep);
  q.pos = { x: 0.5, y: 0, z: 0.5 };
  q.yaw = 0;
  q.onGround = true;
  for (let i = 0; i < 90; i++) q.update(1 / 60, { x: 1, z: 0 }, false);
  expect(q.pos.x).toBeLessThan(2);
});

test('player fly and negative dt clamp', () => {
  const p = new Player({ ...CONFIG.player }, (_x, y) => y < 0);
  p.pos = { x: 0.5, y: 2, z: 0.5 };
  p.update(-1, { x: 0, z: 0 }, true, { fly: true });
  expect(p.pos.y).toBe(2);
  for (let i = 0; i < 60; i++) p.update(1 / 60, { x: 0, z: 0 }, true, { fly: true });
  expect(p.pos.y).toBeGreaterThan(5);
});

test('inventory stacks, crafting is atomic, tools break', () => {
  const inv = new Inventory(4);
  expect(inv.add('block:log', 2)).toBe(0);
  expect(inv.craft({ 'block:log': 1 }, 'block:planks', 4)).toBe(true);
  expect(inv.count('block:planks')).toBe(4);
  expect(inv.craft({ diamond: 3 }, 'diamond-pickaxe', 1)).toBe(false);
  inv.add('wood-pickaxe', 1);
  const slot = inv.slots.findIndex((s) => s?.itemId === 'wood-pickaxe');
  const stack = inv.slots[slot];
  if (stack) stack.durability = 1;
  expect(inv.damageTool(slot)).toBe(true);
  expect(inv.count('wood-pickaxe')).toBe(0);
});

test('clock phases and vitals rules', () => {
  const clock = new WorldClock(600, 0.32);
  expect(clock.phase).toBe('day');
  clock.setTime(0.9);
  expect(clock.isNight).toBe(true);
  expect(Vitals.fallDamage(10)).toBe(0);
  expect(Vitals.fallDamage(20)).toBeGreaterThan(0);
  const v = new Vitals(10, 10);
  expect(v.eat(4)).toBe(true);
  expect(v.hunger).toBe(14);
});

test('rng is deterministic and streams diverge', () => {
  const a = new Rng(42);
  const b = new Rng(42);
  expect([a.next(), a.next()]).toEqual([b.next(), b.next()]);
  expect(new Rng(42).stream('trees').next()).not.toBe(new Rng(42).stream('caves').next());
});
