import { describe, expect, it } from 'vitest';

import { BLOCK, BLOCKS, PLACEABLE_IDS } from '../src/config/blocks';
import { ITEMS, RECIPES, itemDef } from '../src/config/items';
import { BlockEntities } from '../src/domain/block-entities';

describe('Batch 1 foundation registry', () => {
  it('allocates blocks 23-44 with drops that resolve to items', () => {
    for (let id = 23; id <= 44; id++) expect(BLOCKS[id]).toBeDefined();
    for (const def of Object.values(BLOCKS)) {
      expect(def.drop === null || itemDef(def.drop) !== undefined).toBe(true);
    }
    const blockItemIds = new Set(Object.values(ITEMS).map((i) => i.blockId));
    for (const id of PLACEABLE_IDS) expect(blockItemIds.has(id)).toBe(true);
  });

  it('ore drops are raw and every recipe input/output resolves', () => {
    expect(BLOCKS[BLOCK.ironOre]?.drop).toBe('raw-iron');
    expect(BLOCKS[BLOCK.goldOre]?.drop).toBe('raw-gold');
    for (const recipe of RECIPES) {
      expect(itemDef(recipe.output)).toBeDefined();
      for (const input of Object.keys(recipe.inputs)) expect(itemDef(input)).toBeDefined();
    }
    expect(ITEMS['iron-chestplate']?.armorPoints).toBeGreaterThan(0);
    expect(ITEMS['bow']?.tool).toBe('bow');
  });

  it('block-entity sidecar round-trips and drops invalid save data', () => {
    const entities = new BlockEntities();
    entities.set(1, 2, 3, { kind: 'sign', text: 'Base' });
    entities.set(-5, 10, 7, { kind: 'openable', open: true });
    const restored = new BlockEntities();
    expect(restored.load(JSON.parse(JSON.stringify(entities.serialize())))).toBe(2);
    expect(restored.get(1, 2, 3)).toEqual({ kind: 'sign', text: 'Base' });
    expect(
      restored.load({
        'x,y,z': { kind: 'sign', text: 'bad key' },
        '1,1,1': {
          kind: 'chest',
          slots: [
            { itemId: 'nope', count: 5 },
            { itemId: 'coal', count: 999 },
          ],
        },
        '2,2,2': { kind: 'mystery' },
      }),
    ).toBe(1);
    const chest = restored.get(1, 1, 1);
    expect(chest?.kind).toBe('chest');
    expect(chest?.kind === 'chest' ? chest.slots[0] : 'missing').toBeNull();
    expect(chest?.kind === 'chest' ? chest.slots[1]?.count : -1).toBe(64);
  });
});
