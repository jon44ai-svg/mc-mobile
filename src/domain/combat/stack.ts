import { itemDef } from '../../config/items';
import type { ItemStack } from '../inventory';

export function cloneStack(stack: ItemStack): ItemStack {
  return { ...stack };
}

/** A stack that can exist in an inventory: known item, positive count, not broken. */
export function isLiveStack(stack: ItemStack | null): stack is ItemStack {
  if (!stack || !itemDef(stack.itemId)) return false;
  if (!Number.isInteger(stack.count) || stack.count <= 0) return false;
  if (stack.durability !== undefined && (!Number.isFinite(stack.durability) || stack.durability <= 0)) return false;
  return true;
}
