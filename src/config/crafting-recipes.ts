/** Tap-to-craft recipes (mobile-first; no drag grid). */

export interface Recipe {
  readonly id: string;
  readonly output: string;
  readonly count: number;
  readonly inputs: Readonly<Record<string, number>>;
}

/** Tap-to-craft recipes (mobile-first; no drag grid). */
const RECIPE_LIST: Recipe[] = [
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
];

export const RECIPES: readonly Recipe[] = Object.freeze(
  RECIPE_LIST.map((r) => Object.freeze({ ...r, inputs: Object.freeze({ ...r.inputs }) })),
);
