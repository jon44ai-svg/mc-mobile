import { BLOCKS, type ToolKind } from './blocks';
import { DEFAULT_STACK_SIZE } from './config';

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
  readonly armorSlot: 'helmet' | 'chestplate' | 'leggings' | 'boots' | null;
  readonly armorPoints: number;
  readonly damage: number;
}

function item(partial: Partial<ItemDef> & Pick<ItemDef, 'id' | 'name' | 'ui'>): ItemDef {
  const def: Omit<ItemDef, 'category'> & Pick<ItemDef, 'id' | 'name' | 'ui'> = {
    blockId: null,
    tool: 'none',
    tier: 0,
    speed: 1,
    durability: Infinity,
    food: 0,
    stack: DEFAULT_STACK_SIZE,
    armorSlot: null,
    armorPoints: 0,
    damage: 1,
    ...partial,
  };
  const category: ItemCategory =
    partial.category ??
    (def.blockId !== null
      ? 'blocks'
      : def.tool !== 'none' || def.armorSlot !== null || def.id === 'shield'
        ? 'tools'
        : def.food > 0
          ? 'food'
          : 'materials');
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
    damage: 4,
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
    damage: 5,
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
    damage: 6,
    id: 'iron-sword',
    name: 'Iron Sword',
    ui: '#e8e8e8',
    tool: 'sword',
    tier: 3,
    speed: 1,
    durability: 520,
    stack: 1,
  }),

  'raw-iron': item({ id: 'raw-iron', name: 'Raw Iron', ui: '#c8a583' }),
  'raw-gold': item({ id: 'raw-gold', name: 'Raw Gold', ui: '#e8c84f' }),
  charcoal: item({ id: 'charcoal', name: 'Charcoal', ui: '#333333' }),
  string: item({ id: 'string', name: 'String', ui: '#e8e8e8' }),
  bucket: item({ id: 'bucket', name: 'Bucket', ui: '#b8b8b8', stack: 16 }),
  'water-bucket': item({ id: 'water-bucket', name: 'Water Bucket', ui: '#2f6fd6', stack: 1 }),
  'lava-bucket': item({ id: 'lava-bucket', name: 'Lava Bucket', ui: '#f06a1e', stack: 1 }),
  bow: item({ id: 'bow', name: 'Bow', ui: '#8a6a3e', tool: 'bow', tier: 1, durability: 240, stack: 1, damage: 6 }),
  arrow: item({ id: 'arrow', name: 'Arrow', ui: '#d8d8d8' }),
  shield: item({ id: 'shield', name: 'Shield', ui: '#a87f49', durability: 300, stack: 1 }),
  'iron-axe': item({
    id: 'iron-axe',
    name: 'Iron Axe',
    ui: '#d8d8d8',
    tool: 'axe',
    tier: 3,
    speed: 5.5,
    durability: 520,
    stack: 1,
    damage: 5,
  }),
  'iron-shovel': item({
    id: 'iron-shovel',
    name: 'Iron Shovel',
    ui: '#e8e8e8',
    tool: 'shovel',
    tier: 3,
    speed: 5.5,
    durability: 520,
    stack: 1,
  }),
  'wood-hoe': item({
    id: 'wood-hoe',
    name: 'Wood Hoe',
    ui: '#b28a50',
    tool: 'hoe',
    tier: 1,
    durability: 120,
    stack: 1,
  }),
  'stone-hoe': item({
    id: 'stone-hoe',
    name: 'Stone Hoe',
    ui: '#909090',
    tool: 'hoe',
    tier: 2,
    durability: 260,
    stack: 1,
  }),
  'iron-hoe': item({
    id: 'iron-hoe',
    name: 'Iron Hoe',
    ui: '#d8d8d8',
    tool: 'hoe',
    tier: 3,
    durability: 520,
    stack: 1,
  }),
  'wheat-seeds': item({ id: 'wheat-seeds', name: 'Wheat Seeds', ui: '#a8c86a' }),
  wheat: item({ id: 'wheat', name: 'Wheat', ui: '#d8b84f' }),
  carrot: item({ id: 'carrot', name: 'Carrot', ui: '#e07b2e', food: 3, stack: 16 }),
  potato: item({ id: 'potato', name: 'Potato', ui: '#c8a86a', food: 2, stack: 16 }),
  'baked-potato': item({ id: 'baked-potato', name: 'Baked Potato', ui: '#a87f49', food: 5, stack: 16 }),
  bread: item({ id: 'bread', name: 'Bread', ui: '#d8a84f', food: 5, stack: 16 }),
  'cooked-meat': item({ id: 'cooked-meat', name: 'Cooked Meat', ui: '#8a4a32', food: 8, stack: 16 }),
  'iron-helmet': item({
    id: 'iron-helmet',
    name: 'Iron Helmet',
    ui: '#d8d8d8',
    armorSlot: 'helmet',
    armorPoints: 2,
    durability: 300,
    stack: 1,
  }),
  'iron-chestplate': item({
    id: 'iron-chestplate',
    name: 'Iron Chestplate',
    ui: '#c8c8c8',
    armorSlot: 'chestplate',
    armorPoints: 6,
    durability: 400,
    stack: 1,
  }),
  'iron-leggings': item({
    id: 'iron-leggings',
    name: 'Iron Leggings',
    ui: '#d0d0d0',
    armorSlot: 'leggings',
    armorPoints: 5,
    durability: 380,
    stack: 1,
  }),
  'iron-boots': item({
    id: 'iron-boots',
    name: 'Iron Boots',
    ui: '#b8b8b8',
    armorSlot: 'boots',
    armorPoints: 2,
    durability: 300,
    stack: 1,
  }),
  'diamond-helmet': item({
    id: 'diamond-helmet',
    name: 'Diamond Helmet',
    ui: '#5fe8e0',
    armorSlot: 'helmet',
    armorPoints: 3,
    durability: 700,
    stack: 1,
  }),
  'diamond-chestplate': item({
    id: 'diamond-chestplate',
    name: 'Diamond Chestplate',
    ui: '#4fd8d0',
    armorSlot: 'chestplate',
    armorPoints: 8,
    durability: 900,
    stack: 1,
  }),
  'diamond-leggings': item({
    id: 'diamond-leggings',
    name: 'Diamond Leggings',
    ui: '#55e0d8',
    armorSlot: 'leggings',
    armorPoints: 6,
    durability: 850,
    stack: 1,
  }),
  'diamond-boots': item({
    id: 'diamond-boots',
    name: 'Diamond Boots',
    ui: '#45c8c0',
    armorSlot: 'boots',
    armorPoints: 3,
    durability: 700,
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
      { id: 'chest', output: 'block:chest', count: 1, inputs: { 'block:planks': 8 } },
      { id: 'furnace', output: 'block:furnace', count: 1, inputs: { 'block:cobble': 8 } },
      { id: 'crafting-table', output: 'block:crafting-table', count: 1, inputs: { 'block:planks': 4 } },
      { id: 'door', output: 'block:door', count: 1, inputs: { 'block:planks': 6 } },
      { id: 'trapdoor', output: 'block:trapdoor', count: 1, inputs: { 'block:planks': 6 } },
      { id: 'fence', output: 'block:fence', count: 3, inputs: { 'block:planks': 4, stick: 2 } },
      { id: 'fence-gate', output: 'block:fence-gate', count: 1, inputs: { 'block:planks': 2, stick: 4 } },
      { id: 'bed', output: 'block:bed', count: 1, inputs: { 'block:planks': 3, 'block:leaves': 3 } },
      { id: 'ladder', output: 'block:ladder', count: 3, inputs: { stick: 7 } },
      { id: 'stairs', output: 'block:stairs', count: 4, inputs: { 'block:planks': 6 } },
      { id: 'slab', output: 'block:slab', count: 6, inputs: { 'block:planks': 3 } },
      { id: 'sign', output: 'block:sign', count: 3, inputs: { 'block:planks': 6, stick: 1 } },
      { id: 'bucket', output: 'bucket', count: 1, inputs: { iron: 3 } },
      { id: 'bow', output: 'bow', count: 1, inputs: { stick: 3, string: 3 } },
      { id: 'arrow', output: 'arrow', count: 4, inputs: { stick: 1, 'block:gravel': 1 } },
      { id: 'shield', output: 'shield', count: 1, inputs: { 'block:planks': 6, iron: 1 } },
      { id: 'iron-axe', output: 'iron-axe', count: 1, inputs: { iron: 3, stick: 2 } },
      { id: 'iron-shovel', output: 'iron-shovel', count: 1, inputs: { iron: 1, stick: 2 } },
      { id: 'wood-hoe', output: 'wood-hoe', count: 1, inputs: { 'block:planks': 2, stick: 2 } },
      { id: 'stone-hoe', output: 'stone-hoe', count: 1, inputs: { 'block:cobble': 2, stick: 2 } },
      { id: 'iron-hoe', output: 'iron-hoe', count: 1, inputs: { iron: 2, stick: 2 } },
      { id: 'bread', output: 'bread', count: 1, inputs: { wheat: 3 } },
      { id: 'iron-helmet', output: 'iron-helmet', count: 1, inputs: { iron: 5 } },
      { id: 'iron-chestplate', output: 'iron-chestplate', count: 1, inputs: { iron: 8 } },
      { id: 'iron-leggings', output: 'iron-leggings', count: 1, inputs: { iron: 7 } },
      { id: 'iron-boots', output: 'iron-boots', count: 1, inputs: { iron: 4 } },
      { id: 'diamond-helmet', output: 'diamond-helmet', count: 1, inputs: { diamond: 5 } },
      { id: 'diamond-chestplate', output: 'diamond-chestplate', count: 1, inputs: { diamond: 8 } },
      { id: 'diamond-leggings', output: 'diamond-leggings', count: 1, inputs: { diamond: 7 } },
      { id: 'diamond-boots', output: 'diamond-boots', count: 1, inputs: { diamond: 4 } },
    ] as Recipe[]
  ).map((r) => Object.freeze({ ...r, inputs: Object.freeze({ ...r.inputs }) })),
);
