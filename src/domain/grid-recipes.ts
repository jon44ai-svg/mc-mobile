import { RECIPES, type Recipe } from '../config/items';

/**
 * Grid recipe registry. Tap-to-craft RECIPES (config/items) is the
 * single source of truth for what exists, its output/count/inputs:
 * tool/armor grid recipes are derived from it via pattern tables,
 * and any tap recipe with no explicit grid shape is derived as
 * shapeless — so a new tap recipe can never again be uncraftable
 * on the grid (iron axe/shovel, brick, sandstone were). Explicit
 * shapes below are parity-checked against RECIPES in tests.
 * Substitutions: bed uses leaves, arrows gravel (no wool/flint items).
 */

export interface ShapedGridRecipe {
  readonly kind: 'shaped';
  readonly id: string;
  readonly output: string;
  readonly count: number;
  readonly pattern: readonly string[];
  readonly key: Readonly<Record<string, string>>;
}

export interface ShapelessGridRecipe {
  readonly kind: 'shapeless';
  readonly id: string;
  readonly output: string;
  readonly count: number;
  readonly inputs: readonly string[];
}

export type GridRecipe = ShapedGridRecipe | ShapelessGridRecipe;

const PLANKS = 'block:planks';
const COBBLE = 'block:cobble';
const STICK = 'stick';
const IRON = 'iron';

const shaped = (
  id: string,
  output: string,
  count: number,
  pattern: readonly string[],
  key: Readonly<Record<string, string>>,
): ShapedGridRecipe =>
  Object.freeze({
    kind: 'shaped',
    id,
    output,
    count,
    pattern: Object.freeze([...pattern]),
    key: Object.freeze({ ...key }),
  });

const shapeless = (id: string, output: string, count: number, inputs: readonly string[]): ShapelessGridRecipe =>
  Object.freeze({ kind: 'shapeless', id, output, count, inputs: Object.freeze([...inputs]) });

const TOOL_PATTERNS: Readonly<Record<string, readonly string[]>> = {
  pickaxe: ['MMM', ' S ', ' S '],
  axe: ['MM', 'MS', ' S'],
  shovel: ['M', 'S', 'S'],
  sword: ['M', 'M', 'S'],
  hoe: ['MM', ' S', ' S'],
};

const ARMOR_PATTERNS: Readonly<Record<string, readonly string[]>> = {
  helmet: ['MMM', 'M M'],
  chestplate: ['M M', 'MMM', 'MMM'],
  leggings: ['MMM', 'M M', 'M M'],
  boots: ['M M', 'M M'],
};

const EXPLICIT: readonly GridRecipe[] = [
  shapeless('planks', PLANKS, 4, ['block:log']),
  shapeless('planks-jungle', PLANKS, 4, ['block:jungle-log']),
  shapeless('planks-acacia', PLANKS, 4, ['block:acacia-log']),
  shapeless('sticks', STICK, 4, [PLANKS, PLANKS]),
  shapeless('torch', 'block:torch', 4, ['coal', STICK]),
  shapeless('torch-charcoal', 'block:torch', 4, ['charcoal', STICK]),
  shapeless('bread', 'bread', 1, ['wheat', 'wheat', 'wheat']),
  shapeless('arrow', 'arrow', 4, [STICK, 'block:gravel']),
  shaped('chest', 'block:chest', 1, ['PPP', 'P P', 'PPP'], { P: PLANKS }),
  shaped('furnace', 'block:furnace', 1, ['CCC', 'C C', 'CCC'], { C: COBBLE }),
  shaped('crafting-table', 'block:crafting-table', 1, ['PP', 'PP'], { P: PLANKS }),
  shaped('door', 'block:door', 1, ['PP', 'PP', 'PP'], { P: PLANKS }),
  shaped('trapdoor', 'block:trapdoor', 1, ['PPP', 'PPP'], { P: PLANKS }),
  shaped('fence-gate', 'block:fence-gate', 1, ['SPS', 'SPS'], { P: PLANKS, S: STICK }),
  shaped('bed', 'block:bed', 1, ['LLL', 'PPP'], { P: PLANKS, L: 'block:leaves' }),
  shaped('ladder', 'block:ladder', 3, ['S S', 'SSS', 'S S'], { S: STICK }),
  shaped('stairs', 'block:stairs', 4, ['P  ', 'PP ', 'PPP'], { P: PLANKS }),
  shaped('slab', 'block:slab', 6, ['PPP'], { P: PLANKS }),
  shaped('fence', 'block:fence', 3, ['PSP', 'PSP'], { P: PLANKS, S: STICK }),
  shaped('sign', 'block:sign', 3, ['PPP', 'PPP', ' S '], { P: PLANKS, S: STICK }),
  shaped('bucket', 'bucket', 1, ['I I', ' I '], { I: IRON }),
  shaped('bow', 'bow', 1, [' ST', 'S T', ' ST'], { S: STICK, T: 'string' }),
  shaped('shield', 'shield', 1, ['PIP', 'PPP', ' P '], { P: PLANKS, I: IRON }),
];

function patternFor(id: string): readonly string[] | undefined {
  const kind = id.slice(id.lastIndexOf('-') + 1);
  return TOOL_PATTERNS[kind] ?? ARMOR_PATTERNS[kind];
}

function derive(recipe: Recipe): GridRecipe {
  const pattern = patternFor(recipe.id);
  const material = Object.keys(recipe.inputs).find((id) => id !== STICK);
  if (pattern !== undefined && material !== undefined) {
    return shaped(recipe.id, recipe.output, recipe.count, pattern, { M: material, S: STICK });
  }
  const inputs = Object.entries(recipe.inputs).flatMap(([id, n]) => Array.from({ length: n }, () => id));
  return shapeless(recipe.id, recipe.output, recipe.count, inputs);
}

const explicitIds = new Set(EXPLICIT.map((r) => r.id));

export const GRID_RECIPES: readonly GridRecipe[] = Object.freeze([
  ...EXPLICIT,
  ...RECIPES.filter((r) => !explicitIds.has(r.id)).map(derive),
]);

/** Ingredient multiset a grid recipe consumes (parity checks vs RECIPES). */
export function gridRecipeInputs(recipe: GridRecipe): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  const add = (id: string): void => {
    counts[id] = (counts[id] ?? 0) + 1;
  };
  if (recipe.kind === 'shapeless') recipe.inputs.forEach(add);
  else
    for (const row of recipe.pattern)
      for (const ch of row) {
        const id = recipe.key[ch];
        if (id !== undefined) add(id);
      }
  return counts;
}
