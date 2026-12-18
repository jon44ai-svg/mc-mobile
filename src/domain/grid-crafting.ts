import { CRAFTING_GRID_CELLS } from '../config/config';
import type { ShapedGridRecipe, ShapelessGridRecipe } from './grid-recipes';
import { GRID_RECIPES } from './grid-recipes';
import type { Inventory } from './inventory';

export { GRID_RECIPES, gridRecipeInputs } from './grid-recipes';
export type { GridRecipe, ShapedGridRecipe, ShapelessGridRecipe } from './grid-recipes';

/**
 * Crafting-table 3x3 matching. Empty borders are trimmed (a 2x2
 * recipe matches in any corner), shaped patterns also match
 * mirrored, shapeless match any arrangement of exactly their
 * ingredients. First match in declaration order wins.
 */

export type GridCell = string | null;
export type CraftGrid = readonly GridCell[];

export interface GridMatch {
  readonly recipeId: string;
  readonly output: string;
  readonly count: number;
  /** Per-cell consumption mirroring the 9 grid positions. */
  readonly consume: readonly GridCell[];
}

export function createEmptyGrid(): GridCell[] {
  return Array.from({ length: CRAFTING_GRID_CELLS }, () => null);
}

interface TrimmedGrid {
  readonly cells: readonly GridCell[];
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
    minRow = Math.min(minRow, Math.floor(i / 3));
    maxRow = Math.max(maxRow, Math.floor(i / 3));
    minCol = Math.min(minCol, i % 3);
    maxCol = Math.max(maxCol, i % 3);
  }
  if (maxRow < 0) return null;
  const cells: GridCell[] = [];
  const indices: number[] = [];
  for (let row = minRow; row <= maxRow; row++)
    for (let col = minCol; col <= maxCol; col++) {
      cells.push(grid[row * 3 + col] ?? null);
      indices.push(row * 3 + col);
    }
  return { cells, indices };
}

function compilePattern(recipe: ShapedGridRecipe): readonly (readonly GridCell[])[] {
  const width = Math.max(...recipe.pattern.map((row) => row.length));
  const matrix: GridCell[][] = recipe.pattern.map((row) =>
    Array.from({ length: width }, (_, col) => {
      const ch = row[col] ?? ' ';
      return ch === ' ' || ch === '.' ? null : (recipe.key[ch] ?? null);
    }),
  );
  const filled = (cells: readonly GridCell[]): boolean => cells.some((c) => c !== null);
  while (matrix.length > 0 && !filled(matrix[0] ?? [])) matrix.shift();
  while (matrix.length > 0 && !filled(matrix[matrix.length - 1] ?? [])) matrix.pop();
  let left = 0;
  let right = width - 1;
  while (left <= right && matrix.every((row) => row[left] === null)) left++;
  while (right >= left && matrix.every((row) => row[right] === null)) right--;
  const trimmed = matrix.map((row) => row.slice(left, right + 1));
  const mirrored = trimmed.map((row) => row.map((_, i) => row[row.length - 1 - i] ?? null));
  return JSON.stringify(trimmed) === JSON.stringify(mirrored) ? [trimmed.flat()] : [trimmed.flat(), mirrored.flat()];
}

const COMPILED: ReadonlyMap<string, readonly (readonly GridCell[])[]> = new Map(
  GRID_RECIPES.filter((r): r is ShapedGridRecipe => r.kind === 'shaped').map((r) => [r.id, compilePattern(r)]),
);

function matchShaped(recipe: ShapedGridRecipe, trimmed: TrimmedGrid): boolean {
  return (COMPILED.get(recipe.id) ?? []).some(
    (variant) => variant.length === trimmed.cells.length && variant.every((cell, i) => cell === trimmed.cells[i]),
  );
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

export function matchGrid(grid: CraftGrid): GridMatch | null {
  const trimmed = trimGrid(grid);
  if (!trimmed) return null;
  for (const recipe of GRID_RECIPES) {
    const matched = recipe.kind === 'shaped' ? matchShaped(recipe, trimmed) : matchShapeless(recipe, trimmed);
    if (!matched) continue;
    const consume: GridCell[] = Array.from({ length: CRAFTING_GRID_CELLS }, () => null);
    trimmed.indices.forEach((gridIndex, i) => {
      consume[gridIndex] = trimmed.cells[i] ?? null;
    });
    return { recipeId: recipe.id, output: recipe.output, count: recipe.count, consume };
  }
  return null;
}

/** Atomic craft via Inventory.craft; grid state is the caller's to decrement. */
export function craftFromGrid(inventory: Inventory, grid: CraftGrid): GridMatch | null {
  const match = matchGrid(grid);
  if (!match) return null;
  const inputs: Record<string, number> = {};
  for (const cell of match.consume) if (cell !== null) inputs[cell] = (inputs[cell] ?? 0) + 1;
  return inventory.craft(inputs, match.output, match.count) ? match : null;
}
