import { itemDef } from '../../config/items';
import type { FurnaceState } from './states';

/** Seconds of smelting per item. */
export const SMELT_SECONDS = 10;

/** Input item id -> output item id (one in, one out). */
export const SMELTING: Readonly<Record<string, string>> = Object.freeze({
  'raw-iron': 'iron',
  'raw-gold': 'gold',
  'block:sand': 'block:glass',
  'block:cobble': 'block:stone',
  meat: 'cooked-meat',
  potato: 'baked-potato',
  'block:log': 'charcoal',
  'block:jungle-log': 'charcoal',
  'block:acacia-log': 'charcoal',
  'block:clay': 'block:brick',
});

/**
 * Burn seconds per fuel item. Coal/charcoal smelt 8 items (80s);
 * logs and planks 1.5 items (15s); a stick half an item (5s).
 */
export const FUEL_SECONDS: Readonly<Record<string, number>> = Object.freeze({
  coal: 80,
  charcoal: 80,
  'block:log': 15,
  'block:jungle-log': 15,
  'block:acacia-log': 15,
  'block:planks': 15,
  stick: 5,
});

/** Output item id for a smeltable input, else null. */
export function smeltResult(itemId: string): string | null {
  return Object.hasOwn(SMELTING, itemId) ? (SMELTING[itemId] ?? null) : null;
}

/** Burn seconds for a fuel item; 0 when the item is not fuel. */
export function fuelSeconds(itemId: string): number {
  return Object.hasOwn(FUEL_SECONDS, itemId) ? (FUEL_SECONDS[itemId] ?? 0) : 0;
}

export function isFuel(itemId: string): boolean {
  return fuelSeconds(itemId) > 0;
}

/**
 * True when the furnace has a smeltable input AND room for the result:
 * output empty, or same item below its stack limit. Fuel is only ever
 * consumed while this holds, so fuel is never wasted on a blocked or
 * empty furnace.
 */
export function canSmelt(state: FurnaceState): boolean {
  const input = state.input;
  if (!input || input.count <= 0) return false;
  const result = smeltResult(input.itemId);
  if (!result) return false;
  const output = state.output;
  if (!output) return true;
  if (output.itemId !== result) return false;
  const def = itemDef(result);
  return def !== undefined && output.count < def.stack;
}

/** Lit = actively burning (drives the furnace glow / crackle). */
export function isFurnaceLit(state: FurnaceState): boolean {
  return state.burnLeft > 0 && canSmelt(state);
}
