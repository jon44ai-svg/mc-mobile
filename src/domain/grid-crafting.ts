import type { Inventory } from './inventory';

/**
 * Crafting-table 3x3 grid (Batch 1 #15). Pure domain: the grid is UI
 * state (9 cells, row-major, item id or null), matching is data-driven,
 * and {@link craftFromGrid} runs the atomic inventory transaction.
 * Tap-to-craft (config/items RECIPES) stays as the mobile shortcut;
 * grid outputs/counts mirror it where a tap recipe exists.
 *
 * Matching: empty border rows/columns are trimmed, so a 2x2 recipe
 * matches in any corner. Shaped patterns also match mirrored
 * horizontally (axe/hoe/bow work facing either way). Shapeless recipes
 * match any arrangement of exactly their ingredients. Recipes are
 * tried in declaration order; first match wins.
 *
 * Substitutions forced by the item registry (no wool/flint/feather/
 * leather items): bed uses leaves as the soft layer (same as the tap
 * recipe), arrows use gravel as the tip. Iron axe/shovel items do not
 * exist yet, so those two grid recipes land when the items do.
 */

export type GridCell = string | null;
/** 9 cells, row-major: index = row * 3 + col. */
export type CraftGrid = readonly GridCell[];

export interface ShapedGridRecipe {
  readonly kind: 'shaped';
  readonly id: string;
  readonly output: string;
  readonly count: number;
  /** Rows of pattern chars; ' ' and '.' are empty cells. */
  readonly pattern: readonly string[];
  /** Pattern char -> item id. */
  readonly key: Readonly<Record<string, string>>;
}

export interface ShapelessGridRecipe {
  readonly kind: 'shapeless';
  readonly id: string;
  readonly output: string;
  readonly count: number;
  /** Exact ingredient multiset, one entry per consumed item. */
  readonly inputs: readonly string[];
}

export type GridRecipe = ShapedGridRecipe | ShapelessGridRecipe;

export interface GridMatch {
  readonly recipeId: string;
  readonly output: string;
  readonly count: number;
  /**
   * Per-cell consumption mirroring the 9 grid positions: the item id to
   * decrement in that cell, or null. The caller applies this to its
   * grid state after a successful craft.
   */
  readonly consume: readonly GridCell[];
}

const P = 'block:planks';
const C = 'block:cobble';
const S = 'stick';
const I = 'iron';
const D = 'diamond';

function shaped(
  id: string,
  output: string,
  count: number,
  pattern: readonly string[],
  key: Readonly<Record<string, string>>,
): ShapedGridRecipe {
  return Object.freeze({
    kind: 'shaped',
    id,
    output,
    count,
    pattern: Object.freeze([...pattern]),
    key: Object.freeze({ ...key }),
  });
}

function shapeless(id: string, output: string, count: number, inputs: readonly string[]): ShapelessGridRecipe {
  return Object.freeze({ kind: 'shapeless', id, output, count, inputs: Object.freeze([...inputs]) });
}

/** Tool patterns by kind; material char M, stick S. */
const TOOL_PATTERNS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  pickaxe: ['MMM', ' S ', ' S '],
  axe: ['MM', 'MS', ' S'],
  shovel: ['M', 'S', 'S'],
  sword: ['M', 'M', 'S'],
  hoe: ['MM', ' S', ' S'],
});

/** Existing tool items per tier material (iron axe/shovel items pending). */
const TOOL_TIERS: readonly { readonly tier: string; readonly material: string; readonly tools: readonly string[] }[] =
  Object.freeze([
    { tier: 'wood', material: P, tools: ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'] },
    { tier: 'stone', material: C, tools: ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'] },
    { tier: 'iron', material: I, tools: ['pickaxe', 'sword', 'hoe'] },
    { tier: 'diamond', material: D, tools: ['pickaxe'] },
  ]);

const ARMOR_PATTERNS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  helmet: ['MMM', 'M M'],
  chestplate: ['M M', 'MMM', 'MMM'],
  leggings: ['MMM', 'M M', 'M M'],
  boots: ['M M', 'M M'],
});

function toolAndArmorRecipes(): GridRecipe[] {
  const recipes: GridRecipe[] = [];
  for (const { tier, material, tools } of TOOL_TIERS) {
    for (const tool of tools) {
      const pattern = TOOL_PATTERNS[tool] ?? [];
      recipes.push(shaped(`${tier}-${tool}`, `${tier}-${tool}`, 1, pattern, { M: material, S }));
    }
  }
  for (const [tier, material] of [
    ['iron', I],
    ['diamond', D],
  ] as const) {
    for (const [piece, pattern] of Object.entries(ARMOR_PATTERNS)) {
      recipes.push(shaped(`${tier}-${piece}`, `${tier}-${piece}`, 1, pattern, { M: material }));
    }
  }
  return recipes;
}

export const GRID_RECIPES: readonly GridRecipe[] = Object.freeze([
  // Shapeless basics (any arrangement).
  shapeless('planks', P, 4, ['block:log']),
  shapeless('planks-jungle', P, 4, ['block:jungle-log']),
  shapeless('planks-acacia', P, 4, ['block:acacia-log']),
  shapeless('sticks', S, 4, [P, P]),
  shapeless('torch', 'block:torch', 4, ['coal', S]),
  shapeless('torch-charcoal', 'block:torch', 4, ['charcoal', S]),
  shapeless('bread', 'bread', 1, ['wheat', 'wheat', 'wheat']),
  shapeless('arrow', 'arrow', 4, [S, 'block:gravel']),

  // Blocks & furniture.
  shaped('chest', 'block:chest', 1, ['PPP', 'P P', 'PPP'], { P }),
  shaped('furnace', 'block:furnace', 1, ['CCC', 'C C', 'CCC'], { C }),
  shaped('crafting-table', 'block:crafting-table', 1, ['PP', 'PP'], { P }),
  shaped('door', 'block:door', 1, ['PP', 'PP', 'PP'], { P }),
  shaped('trapdoor', 'block:trapdoor', 1, ['PPP', 'PPP'], { P }),
  shaped('fence-gate', 'block:fence-gate', 1, ['SPS', 'SPS'], { P, S }),
  shaped('bed', 'block:bed', 1, ['LLL', 'PPP'], { P, L: 'block:leaves' }),
  shaped('ladder', 'block:ladder', 3, ['S S', 'SSS', 'S S'], { S }),
  shaped('stairs', 'block:stairs', 4, ['P  ', 'PP ', 'PPP'], { P }),
  shaped('slab', 'block:slab', 6, ['PPP'], { P }),
  shaped('fence', 'block:fence', 3, ['PSP', 'PSP'], { P, S }),
  shaped('sign', 'block:sign', 3, ['PPP', 'PPP', ' S '], { P, S }),

  // Gear.
  shaped('bucket', 'bucket', 1, ['I I', ' I '], { I }),
  shaped('bow', 'bow', 1, [' ST', 'S T', ' ST'], { S, T: 'string' }),
  shaped('shield', 'shield', 1, ['PIP', 'PPP', ' P '], { P, I }),

  ...toolAndArmorRecipes(),
]);

export function createEmptyGrid(): GridCell[] {
  return Array.from({ length: 9 }, () => null);
}

interface TrimmedGrid {
  readonly rows: number;
  readonly cols: number;
  /** Row-major trimmed cells. */
  readonly cells: readonly GridCell[];
  /** Original grid index per trimmed cell, for the consume map. */
  readonly indices: readonly number[];
}

function trimGrid(grid: CraftGrid): TrimmedGrid | null {
  if (grid.length !== 9) return null;
  let minRow = 3;
  let maxRow = -1;
  let minCol = 3;
  let maxCol = -1;
  for (let i = 0; i < 9; i++) {
    const cell = grid[i];
    if (cell === null || cell === undefined) continue;
    if (typeof cell !== 'string' || cell.length === 0) return null;
    const row = Math.floor(i / 3);
    const col = i % 3;
    minRow = Math.min(minRow, row);
    maxRow = Math.max(maxRow, row);
    minCol = Math.min(minCol, col);
    maxCol = Math.max(maxCol, col);
  }
  if (maxRow < 0) return null;
  const cells: GridCell[] = [];
  const indices: number[] = [];
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const i = row * 3 + col;
      cells.push(grid[i] ?? null);
      indices.push(i);
    }
  }
  return { rows: maxRow - minRow + 1, cols: maxCol - minCol + 1, cells, indices };
}

/** Compile a shaped pattern (and its mirror) to trimmed cell matrices. */
function compilePattern(recipe: ShapedGridRecipe): readonly (readonly GridCell[])[] {
  const width = Math.max(...recipe.pattern.map((row) => row.length));
  const matrix: GridCell[][] = recipe.pattern.map((row) =>
    Array.from({ length: width }, (_, col) => {
      const ch = row[col] ?? ' ';
      if (ch === ' ' || ch === '.') return null;
      return recipe.key[ch] ?? null;
    }),
  );
  // Trim empty border rows/cols the same way grids are trimmed.
  const filled = (cells: readonly GridCell[]): boolean => cells.some((c) => c !== null);
  while (matrix.length > 0 && !filled(matrix[0] ?? [])) matrix.shift();
  while (matrix.length > 0 && !filled(matrix[matrix.length - 1] ?? [])) matrix.pop();
  let left = 0;
  let right = width - 1;
  while (left <= right && matrix.every((row) => row[left] === null)) left++;
  while (right >= left && matrix.every((row) => row[right] === null)) right--;
  const trimmed = matrix.map((row) => row.slice(left, right + 1));
  const mirrored = trimmed.map((row) => row.map((_, i) => row[row.length - 1 - i] ?? null));
  const same = JSON.stringify(trimmed) === JSON.stringify(mirrored);
  return same ? [trimmed.flat()] : [trimmed.flat(), mirrored.flat()];
}

const COMPILED: ReadonlyMap<string, readonly (readonly GridCell[])[]> = new Map(
  GRID_RECIPES.filter((r): r is ShapedGridRecipe => r.kind === 'shaped').map((r) => [r.id, compilePattern(r)]),
);

function matchShaped(recipe: ShapedGridRecipe, trimmed: TrimmedGrid): boolean {
  for (const variant of COMPILED.get(recipe.id) ?? []) {
    if (variant.length !== trimmed.cells.length) continue;
    if (variant.every((cell, i) => cell === trimmed.cells[i])) return true;
  }
  return false;
}

function matchShapeless(recipe: ShapelessGridRecipe, trimmed: TrimmedGrid): boolean {
  const present = trimmed.cells.filter((c): c is string => c !== null);
  if (present.length !== recipe.inputs.length) return false;
  const remaining = new Map<string, number>();
  for (const input of recipe.inputs) remaining.set(input, (remaining.get(input) ?? 0) + 1);
  for (const cell of present) {
    const left = remaining.get(cell) ?? 0;
    if (left <= 0) return false;
    remaining.set(cell, left - 1);
  }
  return true;
}

/**
 * Match a 3x3 grid against every grid recipe. Returns output, count and
 * the per-cell consume map, or null (empty/invalid/no recipe).
 */
export function matchGrid(grid: CraftGrid): GridMatch | null {
  const trimmed = trimGrid(grid);
  if (!trimmed) return null;
  for (const recipe of GRID_RECIPES) {
    const matched = recipe.kind === 'shaped' ? matchShaped(recipe, trimmed) : matchShapeless(recipe, trimmed);
    if (!matched) continue;
    const consume: GridCell[] = Array.from({ length: 9 }, () => null);
    trimmed.indices.forEach((gridIndex, i) => {
      consume[gridIndex] = trimmed.cells[i] ?? null;
    });
    return { recipeId: recipe.id, output: recipe.output, count: recipe.count, consume };
  }
  return null;
}

/**
 * Craft once from the grid against an inventory: aggregates the consume
 * map into ingredient counts and runs Inventory.craft (atomic — nothing
 * is consumed unless the full output fits). The grid itself is not
 * mutated; on success the caller decrements its cells per
 * `match.consume`. Null when no recipe matches, ingredients are short,
 * or the output does not fit.
 */
export function craftFromGrid(inventory: Inventory, grid: CraftGrid): GridMatch | null {
  const match = matchGrid(grid);
  if (!match) return null;
  const inputs: Record<string, number> = {};
  for (const cell of match.consume) {
    if (cell !== null) inputs[cell] = (inputs[cell] ?? 0) + 1;
  }
  if (!inventory.craft(inputs, match.output, match.count)) return null;
  return match;
}
