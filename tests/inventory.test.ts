import { describe, expect, it } from 'vitest';

import { ITEMS, itemDef } from '../src/config/items';
import { assignHotbarItem, clearHotbarSlot, swapHotbarSlots } from '../src/domain/hotbar';
import { Inventory, halfStackCount } from '../src/domain/inventory';

function invWith(entries: readonly (readonly [number, string, number])[], capacity = 36): Inventory {
  const inv = new Inventory(capacity);
  for (const [slot, itemId, count] of entries) inv.slots[slot] = { itemId, count };
  return inv;
}

describe('inventory move / split / merge / swap', () => {
  it('moves a whole stack to an empty slot', () => {
    const inv = invWith([[0, 'block:dirt', 12]]);
    expect(inv.moveSlot(0, 5)).toBe(true);
    expect(inv.slots[0]).toBeNull();
    expect(inv.slots[5]).toEqual({ itemId: 'block:dirt', count: 12 });
  });

  it('splits a partial stack (half rounds up) and keeps durability on tools', () => {
    const inv = invWith([[0, 'block:dirt', 5]]);
    expect(halfStackCount(5)).toBe(3);
    expect(halfStackCount(1)).toBe(1);
    expect(halfStackCount(0)).toBe(0);
    expect(inv.moveSlot(0, 1, halfStackCount(5))).toBe(true);
    expect(inv.slots[0]?.count).toBe(2);
    expect(inv.slots[1]?.count).toBe(3);

    const tools = new Inventory(4);
    tools.slots[0] = { itemId: 'wood-pickaxe', count: 1, durability: 42 };
    expect(tools.moveSlot(0, 2)).toBe(true);
    expect(tools.slots[2]).toEqual({ itemId: 'wood-pickaxe', count: 1, durability: 42 });
  });

  it('merges same-item stacks up to the stack limit, remainder stays', () => {
    const inv = invWith([
      [0, 'block:dirt', 40],
      [1, 'block:dirt', 50],
    ]);
    expect(inv.moveSlot(0, 1)).toBe(true);
    expect(inv.slots[1]?.count).toBe(64);
    expect(inv.slots[0]?.count).toBe(26);
    // Destination now full: further merge is a no-op.
    expect(inv.moveSlot(0, 1)).toBe(false);
    expect(inv.count('block:dirt')).toBe(90);
  });

  it('merges a partial amount without touching the rest', () => {
    const inv = invWith([
      [0, 'apple', 10],
      [1, 'apple', 14],
    ]);
    expect(inv.moveSlot(0, 1, 1)).toBe(true);
    expect(inv.slots[0]?.count).toBe(9);
    expect(inv.slots[1]?.count).toBe(15);
  });

  it('swaps different items on a whole-stack move, refuses partial onto different', () => {
    const inv = invWith([
      [0, 'block:dirt', 12],
      [1, 'block:stone', 3],
    ]);
    expect(inv.moveSlot(0, 1, 6)).toBe(false);
    expect(inv.slots[0]?.itemId).toBe('block:dirt');
    expect(inv.moveSlot(0, 1)).toBe(true);
    expect(inv.slots[0]).toEqual({ itemId: 'block:stone', count: 3 });
    expect(inv.slots[1]).toEqual({ itemId: 'block:dirt', count: 12 });
  });

  it('rejects invalid moves without mutating', () => {
    const inv = invWith([[0, 'block:dirt', 12]]);
    expect(inv.moveSlot(0, 0)).toBe(false);
    expect(inv.moveSlot(1, 2)).toBe(false);
    expect(inv.moveSlot(0, 99)).toBe(false);
    expect(inv.moveSlot(0, 1, 0)).toBe(false);
    expect(inv.moveSlot(0, 1, 13)).toBe(false);
    expect(inv.moveSlot(0, 1, 2.5)).toBe(false);
    expect(inv.slots[0]).toEqual({ itemId: 'block:dirt', count: 12 });
  });
});

describe('inventory cleanup / insertAt / tidy', () => {
  it('serialize drops zero, negative, non-finite and unknown stacks and clamps counts', () => {
    const inv = new Inventory(6);
    inv.slots[0] = { itemId: 'block:dirt', count: 0 };
    inv.slots[1] = { itemId: 'block:dirt', count: -3 };
    inv.slots[2] = { itemId: 'block:dirt', count: Number.NaN };
    inv.slots[3] = { itemId: 'item:nope', count: 5 };
    inv.slots[4] = { itemId: 'block:dirt', count: 999 };
    inv.slots[5] = { itemId: 'apple', count: 3, durability: 10 };
    const out = inv.serialize();
    expect(out.slice(0, 4)).toEqual([null, null, null, null]);
    expect(out[4]).toEqual({ itemId: 'block:dirt', count: 64 });
    expect(out[5]).toEqual({ itemId: 'apple', count: 3 });
    expect(inv.count('block:dirt')).toBe(64);
  });

  it('insertAt only accepts empty or same-item slots (creative palette drop)', () => {
    const inv = invWith([[0, 'block:dirt', 60]]);
    expect(inv.insertAt(0, 'block:stone', 64)).toBe(0);
    expect(inv.insertAt(0, 'block:dirt', 64)).toBe(4);
    expect(inv.insertAt(1, 'diamond-pickaxe', 64)).toBe(1);
    expect(inv.insertAt(99, 'block:dirt', 1)).toBe(0);
    expect(inv.insertAt(2, 'item:nope', 1)).toBe(0);
  });

  it('tidy merges partials and compacts, preserving order, tools untouched', () => {
    const inv = new Inventory(8);
    inv.slots[1] = { itemId: 'block:dirt', count: 40 };
    inv.slots[3] = { itemId: 'wood-pickaxe', count: 1, durability: 7 };
    inv.slots[5] = { itemId: 'block:dirt', count: 40 };
    inv.slots[6] = { itemId: 'apple', count: 2 };
    expect(inv.tidy()).toBe(true);
    expect(inv.slots[0]).toEqual({ itemId: 'block:dirt', count: 64 });
    expect(inv.slots[1]).toEqual({ itemId: 'wood-pickaxe', count: 1, durability: 7 });
    expect(inv.slots[2]).toEqual({ itemId: 'block:dirt', count: 16 });
    expect(inv.slots[3]).toEqual({ itemId: 'apple', count: 2 });
    expect(inv.slots[4]).toBeNull();
    expect(inv.tidy()).toBe(false);
  });
});

describe('craft max / craft many', () => {
  it('maxCraft is bounded by ingredients and by output space', () => {
    const inv = invWith([[0, 'block:log', 3]]);
    expect(inv.maxCraft({ 'block:log': 1 }, 'block:planks', 4)).toBe(3);
    // Output space bounds it: planks stack fills after one craft and the
    // log stack still occupies the only other slot.
    const tiny = invWith(
      [
        [0, 'block:log', 64],
        [1, 'block:planks', 60],
      ],
      2,
    );
    expect(tiny.maxCraft({ 'block:log': 1 }, 'block:planks', 4)).toBe(1);
    const full = invWith(
      [
        [0, 'block:log', 2],
        [1, 'block:stone', 64],
      ],
      2,
    );
    expect(full.maxCraft({ 'block:log': 1 }, 'block:planks', 4)).toBe(0);
    expect(inv.maxCraft({ diamond: 3 }, 'diamond-pickaxe', 1)).toBe(0);
    expect(inv.maxCraft({}, 'block:planks', 4)).toBe(0);
  });

  it('craftMany crafts up to the request and reports how many happened', () => {
    const inv = invWith([[0, 'block:log', 3]]);
    expect(inv.craftMany({ 'block:log': 1 }, 'block:planks', 4, 10)).toBe(3);
    expect(inv.count('block:planks')).toBe(12);
    expect(inv.craftMany({ 'block:log': 1 }, 'block:planks', 4, 0)).toBe(0);
  });
});

describe('hotbar assignment model', () => {
  const hotbar = ['block:grass', 'block:dirt', null, null, null, null, null, null, 'block:torch'] as const;

  it('assigns to an empty slot without duplicating', () => {
    const next = assignHotbarItem(hotbar, 2, 'block:stone');
    expect(next[2]).toBe('block:stone');
    expect(next.filter((id) => id === 'block:stone')).toHaveLength(1);
  });

  it('assigning an already-assigned item swaps slots instead of duplicating', () => {
    const next = assignHotbarItem(hotbar, 8, 'block:dirt');
    expect(next[8]).toBe('block:dirt');
    expect(next[1]).toBe('block:torch');
    expect(next.filter((id) => id === 'block:dirt')).toHaveLength(1);
  });

  it('swap and clear work; invalid requests are no-ops', () => {
    expect(swapHotbarSlots(hotbar, 0, 8)[0]).toBe('block:torch');
    expect(clearHotbarSlot(hotbar, 0)[0]).toBeNull();
    expect(assignHotbarItem(hotbar, 0, 'item:nope')).toBe(hotbar);
    expect(assignHotbarItem(hotbar, 99, 'block:stone')).toBe(hotbar);
    expect(swapHotbarSlots(hotbar, 0, 0)).toBe(hotbar);
  });
});

describe('item categories (creative palette)', () => {
  it('every item has a category; blocks/tools/food/materials split as expected', () => {
    for (const def of Object.values(ITEMS)) expect(def.category).toBeTruthy();
    expect(itemDef('block:grass')?.category).toBe('blocks');
    expect(itemDef('block:torch')?.category).toBe('blocks');
    expect(itemDef('wood-pickaxe')?.category).toBe('tools');
    expect(itemDef('apple')?.category).toBe('food');
    expect(itemDef('stick')?.category).toBe('materials');
    expect(itemDef('diamond')?.category).toBe('materials');
  });
});
