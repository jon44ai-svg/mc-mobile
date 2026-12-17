import { itemDef, type Recipe } from '../../config/items';
import { Inventory, type ItemStack } from '../../domain/inventory';

/** Pure crafting helpers over a HUD inventory snapshot (unit-testable). */

export function countInInventory(inventory: readonly (ItemStack | null)[], itemId: string): number {
  let total = 0;
  for (const slot of inventory) if (slot?.itemId === itemId) total += slot.count;
  return total;
}

export interface RecipeIngredient {
  readonly itemId: string;
  readonly name: string;
  readonly ui: string;
  readonly have: number;
  readonly need: number;
}

export interface RecipeStatus {
  readonly recipe: Recipe;
  readonly outputName: string;
  readonly outputUi: string;
  readonly ingredients: readonly RecipeIngredient[];
  readonly canCraft: boolean;
}

/** Creative mode bypasses consumption in the game, so everything is craftable. */
export function canCraftRecipe(
  recipe: Recipe,
  inventory: readonly (ItemStack | null)[],
  mode: 'creative' | 'survival' = 'survival',
): boolean {
  if (mode === 'creative') return true;
  // Simulate the atomic domain craft so a full inventory disables the
  // button instead of enabling a craft that will fail on output space.
  const sim = Inventory.deserialize(inventory, Math.max(1, inventory.length));
  return sim.craft(recipe.inputs, recipe.output, recipe.count);
}

export function recipeStatus(
  recipe: Recipe,
  inventory: readonly (ItemStack | null)[],
  mode: 'creative' | 'survival' = 'survival',
): RecipeStatus {
  const output = itemDef(recipe.output);
  return {
    recipe,
    outputName: output?.name ?? recipe.output,
    outputUi: output?.ui ?? '#888888',
    ingredients: Object.entries(recipe.inputs).map(([itemId, need]) => {
      const def = itemDef(itemId);
      return {
        itemId,
        name: def?.name ?? itemId,
        ui: def?.ui ?? '#888888',
        have: countInInventory(inventory, itemId),
        need,
      };
    }),
    canCraft: canCraftRecipe(recipe, inventory, mode),
  };
}

/**
 * Compass label for a yaw in radians. Game facing is
 * forward = (-sin yaw, -cos yaw) in (x, z), north = -Z, east = +X, so
 * yaw 0 = N, yaw -PI/2 = E, yaw +PI/2 = W: bearing runs opposite to yaw.
 * (The minimap arrow rotates by -yaw for the same reason; the two must
 * agree — labelling by +yaw mirrored east/west against the arrow.)
 */
export function compassLabel(yaw: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  const bearing = -yaw;
  const normalized = ((bearing % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const index = Math.round(normalized / (Math.PI / 4)) % 8;
  return dirs[index] ?? 'N';
}

export function formatCoords(coords: { readonly x: number; readonly y: number; readonly z: number }): string {
  return `${Math.floor(coords.x)}, ${Math.floor(coords.y)}, ${Math.floor(coords.z)}`;
}
