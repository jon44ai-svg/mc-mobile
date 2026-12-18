import { describe, expect, it } from 'vitest';

import { itemDef } from '../src/config/items';
import { GRID_RECIPES, craftFromGrid, createEmptyGrid, matchGrid } from '../src/domain/grid-crafting';
import type { CraftGrid, GridCell } from '../src/domain/grid-crafting';
import { Inventory } from '../src/domain/inventory';

const P = 'block:planks';
const C = 'block:cobble';
const S = 'stick';
const I = 'iron';

/** Build a grid from 3 rows of chars via a key map ('.' = empty). */
function grid(rows: readonly string[], key: Readonly<Record<string, string>>): CraftGrid {
  const cells: GridCell[] = [];
  for (const row of rows) {
    for (const ch of row) cells.push(ch === '.' ? null : (key[ch] ?? null));
  }
  return cells;
}

describe('grid recipe registry (#15)', () => {
  it('every recipe input/output resolves to a real item', () => {
    expect(GRID_RECIPES.length).toBeGreaterThan(40);
    for (const recipe of GRID_RECIPES) {
      expect(itemDef(recipe.output)).toBeDefined();
      expect(recipe.count).toBeGreaterThan(0);
      const inputs = recipe.kind === 'shaped' ? Object.values(recipe.key) : recipe.inputs;
      for (const input of inputs) expect(itemDef(input)).toBeDefined();
    }
  });

  it('covers the required Batch 1 outputs', () => {
    const outputs = new Set(GRID_RECIPES.map((r) => r.output));
    for (const required of [
      'block:chest',
      'block:furnace',
      'block:crafting-table',
      'block:door',
      'block:bed',
      'block:ladder',
      'block:stairs',
      'block:slab',
      'block:fence',
      'block:sign',
      'bucket',
      'bow',
      'shield',
      'wood-pickaxe',
      'stone-pickaxe',
      'iron-pickaxe',
      'wood-axe',
      'stone-axe',
      'wood-shovel',
      'stone-shovel',
      'wood-sword',
      'stone-sword',
      'iron-sword',
      'wood-hoe',
      'stone-hoe',
      'iron-hoe',
      'iron-helmet',
      'iron-chestplate',
      'iron-leggings',
      'iron-boots',
      'diamond-helmet',
      'diamond-chestplate',
      'diamond-leggings',
      'diamond-boots',
      P,
      S,
      'block:torch',
      'bread',
      'arrow',
    ]) {
      expect(outputs.has(required)).toBe(true);
    }
  });
});

describe('shaped matching', () => {
  it('matches a full 3x3 chest and reports the consume map', () => {
    const match = matchGrid(grid(['PPP', 'P.P', 'PPP'], { P }));
    expect(match).toMatchObject({ recipeId: 'chest', output: 'block:chest', count: 1 });
    expect(match?.consume.filter((c) => c === P)).toHaveLength(8);
    expect(match?.consume[4]).toBeNull();
  });

  it('trims empty borders: 2x2 crafting table matches in any corner', () => {
    expect(matchGrid(grid(['PP.', 'PP.', '...'], { P }))?.output).toBe('block:crafting-table');
    expect(matchGrid(grid(['...', '.PP', '.PP'], { P }))?.output).toBe('block:crafting-table');
    expect(matchGrid(grid(['...', '...', 'PPP'], { P }))?.output).toBe('block:slab');
  });

  it('matches furnace, door, bed, ladder, stairs, fence, sign, bucket, bow, shield', () => {
    expect(matchGrid(grid(['CCC', 'C.C', 'CCC'], { C }))?.output).toBe('block:furnace');
    expect(matchGrid(grid(['PP.', 'PP.', 'PP.'], { P }))?.output).toBe('block:door');
    expect(matchGrid(grid(['LLL', 'PPP', '...'], { P, L: 'block:leaves' }))?.output).toBe('block:bed');
    expect(matchGrid(grid(['S.S', 'SSS', 'S.S'], { S }))?.output).toBe('block:ladder');
    expect(matchGrid(grid(['P..', 'PP.', 'PPP'], { P }))?.output).toBe('block:stairs');
    expect(matchGrid(grid(['PSP', 'PSP', '...'], { P, S }))?.output).toBe('block:fence');
    expect(matchGrid(grid(['PPP', 'PPP', '.S.'], { P, S }))?.output).toBe('block:sign');
    expect(matchGrid(grid(['I.I', '.I.', '...'], { I }))?.output).toBe('bucket');
    expect(matchGrid(grid(['.ST', 'S.T', '.ST'], { S, T: 'string' }))?.output).toBe('bow');
    expect(matchGrid(grid(['PIP', 'PPP', '.P.'], { P, I }))?.output).toBe('shield');
  });

  it('matches tools and armor across tiers', () => {
    expect(matchGrid(grid(['PPP', '.S.', '.S.'], { P, S }))?.output).toBe('wood-pickaxe');
    expect(matchGrid(grid(['CCC', '.S.', '.S.'], { C, S }))?.output).toBe('stone-pickaxe');
    expect(matchGrid(grid(['III', '.S.', '.S.'], { I, S }))?.output).toBe('iron-pickaxe');
    expect(matchGrid(grid(['CC.', 'CS.', '.S.'], { C, S }))?.output).toBe('stone-axe');
    expect(matchGrid(grid(['P..', 'S..', 'S..'], { P, S }))?.output).toBe('wood-shovel');
    expect(matchGrid(grid(['I..', 'I..', 'S..'], { I, S }))?.output).toBe('iron-sword');
    expect(matchGrid(grid(['II.', '.S.', '.S.'], { I, S }))?.output).toBe('iron-hoe');
    expect(matchGrid(grid(['III', 'I.I', '...'], { I }))?.output).toBe('iron-helmet');
    expect(matchGrid(grid(['I.I', 'III', 'III'], { I }))?.output).toBe('iron-chestplate');
    expect(matchGrid(grid(['DDD', 'D.D', 'D.D'], { D: 'diamond' }))?.output).toBe('diamond-leggings');
    expect(matchGrid(grid(['I.I', 'I.I', '...'], { I }))?.output).toBe('iron-boots');
  });

  it('matches mirrored asymmetric patterns (axe/hoe facing either way)', () => {
    // Axe canonical: MM / MS / .S ; mirrored: MM / SM / S.
    expect(matchGrid(grid(['PP.', 'PS.', '.S.'], { P, S }))?.output).toBe('wood-axe');
    expect(matchGrid(grid(['.PP', '.SP', '.S.'], { P, S }))?.output).toBe('wood-axe');
    // Hoe mirrored.
    expect(matchGrid(grid(['.PP', '.S.', '.S.'], { P, S }))?.output).toBe('wood-hoe');
    // Stairs mirrored (ascending the other way).
    expect(matchGrid(grid(['..P', '.PP', 'PPP'], { P }))?.output).toBe('block:stairs');
  });

  it('rejects wrong shapes, extra items, empty and malformed grids', () => {
    expect(matchGrid(createEmptyGrid())).toBeNull();
    expect(matchGrid([P, P])).toBeNull(); // wrong length
    // Chest with a stick in the middle is not a chest.
    expect(matchGrid(grid(['PPP', 'PSP', 'PPP'], { P, S }))).toBeNull();
    // Slab row plus a stray stick.
    expect(matchGrid(grid(['PPP', '..S', '...'], { P, S }))).toBeNull();
    // A cobble row alone is no recipe (a plank row would be slabs).
    expect(matchGrid(grid(['CCC', '...', '...'], { C }))).toBeNull();
    // Unknown item id in a cell.
    expect(matchGrid(['nope', null, null, null, null, null, null, null, null])).toBeNull();
  });
});

describe('shapeless matching', () => {
  it('matches planks, sticks, torch, bread and arrows in any arrangement', () => {
    expect(matchGrid(grid(['...', '.L.', '...'], { L: 'block:log' }))).toMatchObject({
      output: P,
      count: 4,
    });
    expect(matchGrid(grid(['P..', '.P.', '...'], { P }))).toMatchObject({ output: S, count: 4 });
    expect(matchGrid(grid(['..S', '.C.', '...'], { S, C: 'coal' }))).toMatchObject({
      output: 'block:torch',
      count: 4,
    });
    expect(matchGrid(grid(['W.W', '.W.', '...'], { W: 'wheat' }))).toMatchObject({ output: 'bread', count: 1 });
    expect(matchGrid(grid(['G..', '..S', '...'], { G: 'block:gravel', S }))).toMatchObject({
      output: 'arrow',
      count: 4,
    });
  });

  it('rejects wrong ingredient counts', () => {
    // One plank is not sticks; three planks in an L is not sticks either.
    expect(matchGrid(grid(['P..', '...', '...'], { P }))).toBeNull();
    expect(matchGrid(grid(['PP.', 'P..', '...'], { P }))).toBeNull();
    // Two wheat is not bread.
    expect(matchGrid(grid(['WW.', '...', '...'], { W: 'wheat' }))).toBeNull();
  });
});

describe('craftFromGrid', () => {
  it('consumes ingredients and produces output atomically', () => {
    const inventory = new Inventory();
    inventory.add(P, 8);
    const match = craftFromGrid(inventory, grid(['PPP', 'P.P', 'PPP'], { P }));
    expect(match?.output).toBe('block:chest');
    expect(inventory.count(P)).toBe(0);
    expect(inventory.count('block:chest')).toBe(1);
  });

  it('crafts shapeless with counts (log -> 4 planks)', () => {
    const inventory = new Inventory();
    inventory.add('block:log', 1);
    const match = craftFromGrid(inventory, grid(['L..', '...', '...'], { L: 'block:log' }));
    expect(match).toMatchObject({ output: P, count: 4 });
    expect(inventory.count('block:log')).toBe(0);
    expect(inventory.count(P)).toBe(4);
  });

  it('returns null and mutates nothing when ingredients are short', () => {
    const inventory = new Inventory();
    inventory.add(P, 7); // chest needs 8
    expect(craftFromGrid(inventory, grid(['PPP', 'P.P', 'PPP'], { P }))).toBeNull();
    expect(inventory.count(P)).toBe(7);
    expect(inventory.count('block:chest')).toBe(0);
  });

  it('returns null for a non-matching grid', () => {
    const inventory = new Inventory();
    inventory.add(P, 64);
    expect(craftFromGrid(inventory, createEmptyGrid())).toBeNull();
    expect(inventory.count(P)).toBe(64);
  });
});
