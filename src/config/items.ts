import { BLOCKS, type ToolKind } from './blocks';

/**
 * Item registry: blocks-as-items plus non-block items (tools, food, materials).
 * Data-driven so crafting/inventory/HUD never hard-code item behaviour.
 */
/** Creative-palette grouping; derived from the def, never hand-listed per item. */
export type ItemCategory = 'blocks' | 'tools' | 'food' | 'materials';

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly ui: string;
  readonly category: ItemCategory;
  /** Block id placed when used, if this item is a block. */
  readonly blockId: number | null;
  readonly tool: ToolKind;
  /** Tool tier: 0 hand, 1 wood, 2 stone, 3 iron, 4 diamond. */
  readonly tier: number;
  /** Break-speed multiplier when used on its preferred material. */
  readonly speed: number;
  /** Uses before breaking; Infinity for blocks/food/materials. */
  readonly durability: number;
  /** Hunger restored when eaten, 0 = not food. */
  readonly food: number;
  readonly stack: number;
}

function item(partial: Partial<ItemDef> & Pick<ItemDef, 'id' | 'name' | 'ui'>): ItemDef {
  const def = {
    blockId: null,
    tool: 'none' as ToolKind,
    tier: 0,
    speed: 1,
    durability: Infinity,
    food: 0,
    stack: 64,
    ...partial,
  };
  const category: ItemCategory =
    partial.category ??
    (def.blockId !== null ? 'blocks' : def.tool !== 'none' ? 'tools' : def.food > 0 ? 'food' : 'materials');
  return Object.freeze({ ...def, category });
}

const blockItems: Record<string, ItemDef> = {};
for (const [idText, def] of Object.entries(BLOCKS)) {
  if (!def.placeable) continue;
  const id = Number(idText);
  const key = `block:${def.name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  // Canonical short keys used by block drops/recipes.
  const short: Record<number, string> = {
    1: 'block:grass',
    2: 'block:dirt',
    3: 'block:stone',
    4: 'block:planks',
    5: 'block:sand',
    6: 'block:log',
    7: 'block:leaves',
    8: 'block:cobble',
    9: 'block:brick',
    10: 'block:snow',
    11: 'block:glass',
    13: 'block:gravel',
    18: 'block:flower',
    19: 'block:torch',
    21: 'block:sandstone',
    22: 'block:clay',
  };
  const itemId = short[id] ?? key;
  blockItems[itemId] = item({ id: itemId, name: def.name, ui: def.ui, blockId: id });
}

export const ITEMS: Readonly<Record<string, ItemDef>> = Object.freeze({
  ...blockItems,
  stick: item({ id: 'stick', name: 'Stick', ui: '#8a5a38' }),
  coal: item({ id: 'coal', name: 'Coal', ui: '#222222' }),
  iron: item({ id: 'iron', name: 'Iron', ui: '#d8d8d8' }),
  gold: item({ id: 'gold', name: 'Gold', ui: '#f2d24b' }),
  diamond: item({ id: 'diamond', name: 'Diamond', ui: '#5fe8e0' }),
  apple: item({ id: 'apple', name: 'Apple', ui: '#d63a2f', food: 4, stack: 16 }),
  meat: item({ id: 'meat', name: 'Meat', ui: '#b85c4a', food: 6, stack: 16 }),
  egg: item({ id: 'egg', name: 'Egg', ui: '#f0e6d2', food: 2, stack: 16 }),
  'wood-pickaxe': item({
    id: 'wood-pickaxe',
    name: 'Wood Pickaxe',
    ui: '#b28a50',
    tool: 'pickaxe',
    tier: 1,
    speed: 2.2,
    durability: 120,
    stack: 1,
  }),
  'stone-pickaxe': item({
    id: 'stone-pickaxe',
    name: 'Stone Pickaxe',
    ui: '#909090',
    tool: 'pickaxe',
    tier: 2,
    speed: 3.6,
    durability: 260,
    stack: 1,
  }),
  'iron-pickaxe': item({
    id: 'iron-pickaxe',
    name: 'Iron Pickaxe',
    ui: '#d8d8d8',
    tool: 'pickaxe',
    tier: 3,
    speed: 5.5,
    durability: 520,
    stack: 1,
  }),
  'diamond-pickaxe': item({
    id: 'diamond-pickaxe',
    name: 'Diamond Pickaxe',
    ui: '#5fe8e0',
    tool: 'pickaxe',
    tier: 4,
    speed: 8,
    durability: 1200,
    stack: 1,
  }),
  'wood-axe': item({
    id: 'wood-axe',
    name: 'Wood Axe',
    ui: '#a87f49',
    tool: 'axe',
    tier: 1,
    speed: 2.2,
    durability: 120,
    stack: 1,
  }),
  'stone-axe': item({
    id: 'stone-axe',
    name: 'Stone Axe',
    ui: '#7d7d7d',
    tool: 'axe',
    tier: 2,
    speed: 3.6,
    durability: 260,
    stack: 1,
  }),
  'wood-shovel': item({
    id: 'wood-shovel',
    name: 'Wood Shovel',
    ui: '#be9558',
    tool: 'shovel',
    tier: 1,
    speed: 2.2,
    durability: 120,
    stack: 1,
  }),
  'stone-shovel': item({
    id: 'stone-shovel',
    name: 'Stone Shovel',
    ui: '#8d8d8d',
    tool: 'shovel',
    tier: 2,
    speed: 3.6,
    durability: 260,
    stack: 1,
  }),
  'wood-sword': item({
    id: 'wood-sword',
    name: 'Wood Sword',
    ui: '#c8a86a',
    tool: 'sword',
    tier: 1,
    speed: 1,
    durability: 120,
    stack: 1,
  }),
  'stone-sword': item({
    id: 'stone-sword',
    name: 'Stone Sword',
    ui: '#a0a0a0',
    tool: 'sword',
    tier: 2,
    speed: 1,
    durability: 260,
    stack: 1,
  }),
  'iron-sword': item({
    id: 'iron-sword',
    name: 'Iron Sword',
    ui: '#e8e8e8',
    tool: 'sword',
    tier: 3,
    speed: 1,
    durability: 520,
    stack: 1,
  }),
});

export function itemDef(id: string): ItemDef | undefined {
  return Object.hasOwn(ITEMS, id) ? ITEMS[id] : undefined;
}

export interface Recipe {
  readonly id: string;
  readonly output: string;
  readonly count: number;
  readonly inputs: Readonly<Record<string, number>>;
}

/** Tap-to-craft recipes (mobile-first; no drag grid). */
export const RECIPES: readonly Recipe[] = Object.freeze(
  (
    [
      { id: 'planks', output: 'block:planks', count: 4, inputs: { 'block:log': 1 } },
      { id: 'sticks', output: 'stick', count: 4, inputs: { 'block:planks': 2 } },
      { id: 'torch', output: 'block:torch', count: 4, inputs: { coal: 1, stick: 1 } },
      { id: 'glass', output: 'block:glass', count: 2, inputs: { 'block:sand': 2 } },
      { id: 'brick', output: 'block:brick', count: 2, inputs: { 'block:clay': 2, 'block:stone': 1 } },
      { id: 'sandstone', output: 'block:sandstone', count: 1, inputs: { 'block:sand': 4 } },
      { id: 'wood-pickaxe', output: 'wood-pickaxe', count: 1, inputs: { 'block:planks': 3, stick: 2 } },
      { id: 'stone-pickaxe', output: 'stone-pickaxe', count: 1, inputs: { 'block:cobble': 3, stick: 2 } },
      { id: 'iron-pickaxe', output: 'iron-pickaxe', count: 1, inputs: { iron: 3, stick: 2 } },
      { id: 'diamond-pickaxe', output: 'diamond-pickaxe', count: 1, inputs: { diamond: 3, stick: 2 } },
      { id: 'wood-axe', output: 'wood-axe', count: 1, inputs: { 'block:planks': 3, stick: 2 } },
      { id: 'stone-axe', output: 'stone-axe', count: 1, inputs: { 'block:cobble': 3, stick: 2 } },
      { id: 'wood-shovel', output: 'wood-shovel', count: 1, inputs: { 'block:planks': 1, stick: 2 } },
      { id: 'stone-shovel', output: 'stone-shovel', count: 1, inputs: { 'block:cobble': 1, stick: 2 } },
      { id: 'wood-sword', output: 'wood-sword', count: 1, inputs: { 'block:planks': 2, stick: 1 } },
      { id: 'stone-sword', output: 'stone-sword', count: 1, inputs: { 'block:cobble': 2, stick: 1 } },
      { id: 'iron-sword', output: 'iron-sword', count: 1, inputs: { iron: 2, stick: 1 } },
    ] as Recipe[]
  ).map((r) => Object.freeze({ ...r, inputs: Object.freeze({ ...r.inputs }) })),
);
