import { describe, expect, it } from 'vitest';

import { RECIPES } from '../src/config/items';
import { maxCrafts, recipeStatus, visibleRecipeStatuses } from '../src/presentation/react/crafting';
import { capabilitiesForMode } from '../src/presentation/react/mode-capabilities';
import {
  ALL_ITEMS,
  durabilityFraction,
  itemDetail,
  paletteItems,
  stackLabel,
} from '../src/presentation/react/inventory-model';

describe('creative palette model', () => {
  it('contains every item exactly once, grouped blocks first', () => {
    expect(new Set(ALL_ITEMS.map((d) => d.id)).size).toBe(ALL_ITEMS.length);
    expect(ALL_ITEMS[0]?.category).toBe('blocks');
    expect(paletteItems('', 'all')).toHaveLength(ALL_ITEMS.length);
  });

  it('filters by category tab and search text', () => {
    expect(paletteItems('', 'tools').every((d) => d.category === 'tools')).toBe(true);
    expect(paletteItems('pickaxe', 'all').map((d) => d.id)).toContain('diamond-pickaxe');
    expect(paletteItems('pickaxe', 'blocks')).toHaveLength(0);
    expect(paletteItems('  APPLE ', 'food').map((d) => d.id)).toEqual(['apple']);
    expect(paletteItems('zzz-no-match', 'all')).toHaveLength(0);
  });
});

describe('stack labels and durability', () => {
  it('labels counts, explicit zero, and tool durability', () => {
    expect(stackLabel(null)).toBe('Empty slot');
    expect(stackLabel({ itemId: 'block:dirt', count: 12 })).toBe('Dirt, 12');
    expect(stackLabel({ itemId: 'block:dirt', count: 1 })).toBe('Dirt');
    expect(stackLabel({ itemId: 'block:dirt', count: 0 })).toBe('Dirt, none left');
    expect(stackLabel({ itemId: 'wood-pickaxe', count: 1, durability: 42 })).toBe('Wood Pickaxe, durability 42 of 120');
  });

  it('details describe blocks, tools, food and materials', () => {
    expect(itemDetail('block:dirt')).toContain('Block');
    expect(itemDetail('stone-pickaxe', { itemId: 'stone-pickaxe', count: 1, durability: 10 })).toContain(
      'durability 10/260',
    );
    expect(itemDetail('apple')).toContain('restores 4 hunger');
    expect(itemDetail('stick')).toContain('Material');
  });

  it('durability bar only for damaged tools', () => {
    expect(durabilityFraction({ itemId: 'wood-pickaxe', count: 1 })).toBeNull();
    expect(durabilityFraction({ itemId: 'wood-pickaxe', count: 1, durability: 120 })).toBeNull();
    expect(durabilityFraction({ itemId: 'wood-pickaxe', count: 1, durability: 60 })).toBe(0.5);
    expect(durabilityFraction({ itemId: 'block:dirt', count: 3 })).toBeNull();
    expect(durabilityFraction(null)).toBeNull();
  });
});

describe('crafting status: missing, full, max', () => {
  const pickaxe = RECIPES.find((r) => r.id === 'wood-pickaxe');
  const planks = RECIPES.find((r) => r.id === 'planks');

  it('reports exactly what is missing', () => {
    if (!pickaxe) throw new Error('recipe missing');
    const status = recipeStatus(pickaxe, [{ itemId: 'block:planks', count: 5 }], capabilitiesForMode('survival'));
    expect(status.canCraft).toBe(false);
    expect(status.blockedReason).toBe('missing');
    expect(status.blockedText).toBe('Need 2 more Stick');
    expect(status.ingredients.find((i) => i.itemId === 'stick')?.missing).toBe(2);
    expect(status.maxCrafts).toBe(0);
  });

  it('distinguishes inventory-full from missing ingredients', () => {
    if (!planks) throw new Error('recipe missing');
    const status = recipeStatus(planks, [{ itemId: 'block:log', count: 2 }], capabilitiesForMode('survival'));
    expect(status.blockedReason).toBe('full');
    expect(status.blockedText).toContain('Inventory full');
  });

  it('maxCrafts counts repeatable crafts', () => {
    if (!planks) throw new Error('recipe missing');
    const inventory = [{ itemId: 'block:log', count: 3 }, null, null];
    expect(maxCrafts(planks, inventory, capabilitiesForMode('survival'))).toBe(3);
    expect(recipeStatus(planks, inventory, capabilitiesForMode('survival')).blockedText).toBeNull();
  });

  it('visible recipes: craftable first, search and craftable-only filter', () => {
    const inventory = [{ itemId: 'block:log', count: 2 }, null, null, null];
    const all = visibleRecipeStatuses(RECIPES, inventory, capabilitiesForMode('survival'), '', false);
    expect(all[0]?.recipe.id).toBe('planks');
    expect(all[0]?.canCraft).toBe(true);
    const only = visibleRecipeStatuses(RECIPES, inventory, capabilitiesForMode('survival'), '', true);
    expect(only.every((s) => s.canCraft)).toBe(true);
    const searched = visibleRecipeStatuses(RECIPES, inventory, capabilitiesForMode('survival'), 'torch', false);
    expect(searched.map((s) => s.recipe.id)).toEqual(['torch']);
  });
});
