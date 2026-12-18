import { itemDef, type Recipe } from '../../config/items';
import { Inventory, type ItemStack } from '../../domain/inventory';
import { capabilitiesForMode, type GameModeCapabilities } from './mode-capabilities';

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
  /** How many more are needed for one craft (0 = satisfied). */
  readonly missing: number;
}

export interface RecipeStatus {
  readonly recipe: Recipe;
  readonly outputName: string;
  readonly outputUi: string;
  readonly ingredients: readonly RecipeIngredient[];
  readonly canCraft: boolean;
  /** Crafts possible right now (ingredients + output space); creative = 0 (palette instead). */
  readonly maxCrafts: number;
  /** Why crafting is blocked, for a disabled button that explains itself. */
  readonly blockedReason: 'missing' | 'full' | null;
  /** Human line: "Need 2 more Stick" / "Inventory full" / null when craftable. */
  readonly blockedText: string | null;
}

/**
 * Creative mode has the item palette instead of crafting, so recipes are
 * never "craftable" there (the old bypass added finite stacks and could
 * report success when nothing fit). Survival simulates the atomic domain
 * craft so a full inventory disables the button instead of failing on tap.
 */
export function canCraftRecipe(
  recipe: Recipe,
  inventory: readonly (ItemStack | null)[],
  capabilities: GameModeCapabilities = capabilitiesForMode('survival'),
): boolean {
  return maxCrafts(recipe, inventory, capabilities) > 0;
}

export function maxCrafts(
  recipe: Recipe,
  inventory: readonly (ItemStack | null)[],
  capabilities: GameModeCapabilities = capabilitiesForMode('survival'),
): number {
  if (!capabilities.canCraft) return 0;
  const sim = Inventory.deserialize(inventory, Math.max(1, inventory.length));
  return sim.maxCraft(recipe.inputs, recipe.output, recipe.count);
}

export function recipeStatus(
  recipe: Recipe,
  inventory: readonly (ItemStack | null)[],
  capabilities: GameModeCapabilities = capabilitiesForMode('survival'),
): RecipeStatus {
  const output = itemDef(recipe.output);
  const ingredients = Object.entries(recipe.inputs).map(([itemId, need]) => {
    const def = itemDef(itemId);
    const have = countInInventory(inventory, itemId);
    return {
      itemId,
      name: def?.name ?? itemId,
      ui: def?.ui ?? '#888888',
      have,
      need,
      missing: Math.max(0, need - have),
    };
  });
  const max = maxCrafts(recipe, inventory, capabilities);
  const missingParts = ingredients.filter((i) => i.missing > 0);
  const blockedReason = max > 0 ? null : missingParts.length > 0 ? 'missing' : 'full';
  return {
    recipe,
    outputName: output?.name ?? recipe.output,
    outputUi: output?.ui ?? '#888888',
    ingredients,
    canCraft: max > 0,
    maxCrafts: max,
    blockedReason,
    blockedText:
      blockedReason === 'missing'
        ? `Need ${missingParts.map((i) => `${i.missing} more ${i.name}`).join(', ')}`
        : blockedReason === 'full'
          ? 'Inventory full — no room for the result'
          : null,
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

/**
 * Recipe list for the sheet: optional search + "can craft only", with
 * craftable recipes first (stable within each group) so the useful ones
 * are never buried under 17 disabled rows on a phone.
 */
export function visibleRecipeStatuses(
  recipes: readonly Recipe[],
  inventory: readonly (ItemStack | null)[],
  capabilities: GameModeCapabilities,
  query: string,
  craftableOnly: boolean,
): readonly RecipeStatus[] {
  const q = query.trim().toLowerCase();
  const statuses = recipes
    .map((recipe) => recipeStatus(recipe, inventory, capabilities))
    .filter((status) => {
      if (craftableOnly && !status.canCraft) return false;
      if (q === '') return true;
      return (
        status.outputName.toLowerCase().includes(q) || status.ingredients.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  return [...statuses.filter((s) => s.canCraft), ...statuses.filter((s) => !s.canCraft)];
}
