import { BLOCKS } from './blocks';
import { FOOD_STACK_SIZE } from './config';
import { defineItem, type ItemDef } from './item-def';

/** Blocks-as-items (derived from the block registry) plus materials and food. */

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
  blockItems[itemId] = defineItem({ id: itemId, name: def.name, ui: def.ui, blockId: id });
}

export const MATERIAL_ITEMS: Readonly<Record<string, ItemDef>> = Object.freeze({
  ...blockItems,
  stick: defineItem({ id: 'stick', name: 'Stick', ui: '#8a5a38' }),
  coal: defineItem({ id: 'coal', name: 'Coal', ui: '#222222' }),
  iron: defineItem({ id: 'iron', name: 'Iron', ui: '#d8d8d8' }),
  gold: defineItem({ id: 'gold', name: 'Gold', ui: '#f2d24b' }),
  diamond: defineItem({ id: 'diamond', name: 'Diamond', ui: '#5fe8e0' }),
  apple: defineItem({ id: 'apple', name: 'Apple', ui: '#d63a2f', food: 4, stack: FOOD_STACK_SIZE }),
  meat: defineItem({ id: 'meat', name: 'Meat', ui: '#b85c4a', food: 6, stack: FOOD_STACK_SIZE }),
  egg: defineItem({ id: 'egg', name: 'Egg', ui: '#f0e6d2', food: 2, stack: FOOD_STACK_SIZE }),
  'raw-iron': defineItem({ id: 'raw-iron', name: 'Raw Iron', ui: '#c8a583' }),
  'raw-gold': defineItem({ id: 'raw-gold', name: 'Raw Gold', ui: '#e8c84f' }),
  charcoal: defineItem({ id: 'charcoal', name: 'Charcoal', ui: '#333333' }),
  string: defineItem({ id: 'string', name: 'String', ui: '#e8e8e8' }),
  bucket: defineItem({ id: 'bucket', name: 'Bucket', ui: '#b8b8b8', stack: FOOD_STACK_SIZE }),
  'water-bucket': defineItem({ id: 'water-bucket', name: 'Water Bucket', ui: '#2f6fd6', stack: 1 }),
  'lava-bucket': defineItem({ id: 'lava-bucket', name: 'Lava Bucket', ui: '#f06a1e', stack: 1 }),
  bow: defineItem({
    id: 'bow',
    name: 'Bow',
    ui: '#8a6a3e',
    tool: 'bow',
    tier: 1,
    durability: 240,
    stack: 1,
    damage: 6,
  }),
  arrow: defineItem({ id: 'arrow', name: 'Arrow', ui: '#d8d8d8' }),
  shield: defineItem({ id: 'shield', name: 'Shield', ui: '#a87f49', durability: 300, stack: 1 }),
  'wheat-seeds': defineItem({ id: 'wheat-seeds', name: 'Wheat Seeds', ui: '#a8c86a' }),
  wheat: defineItem({ id: 'wheat', name: 'Wheat', ui: '#d8b84f' }),
  carrot: defineItem({ id: 'carrot', name: 'Carrot', ui: '#e07b2e', food: 3, stack: FOOD_STACK_SIZE }),
  potato: defineItem({ id: 'potato', name: 'Potato', ui: '#c8a86a', food: 2, stack: FOOD_STACK_SIZE }),
  'baked-potato': defineItem({
    id: 'baked-potato',
    name: 'Baked Potato',
    ui: '#a87f49',
    food: 5,
    stack: FOOD_STACK_SIZE,
  }),
  bread: defineItem({ id: 'bread', name: 'Bread', ui: '#d8a84f', food: 5, stack: FOOD_STACK_SIZE }),
  'cooked-meat': defineItem({ id: 'cooked-meat', name: 'Cooked Meat', ui: '#8a4a32', food: 8, stack: FOOD_STACK_SIZE }),
});
