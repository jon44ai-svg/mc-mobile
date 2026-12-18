import { CRAFTING_GRID_CELLS, DEFAULT_STACK_SIZE } from '../config/config';
import { itemDef } from '../config/items';
import type { BlockEntities } from '../domain/block-entities';
import { equipArmor, unequipArmor, type ArmorSet } from '../domain/combat';
import { matchGrid } from '../domain/grid-crafting';
import {
  ensureChest,
  ensureFurnace,
  isFuel,
  quickMoveChestToPlayer,
  quickMovePlayerToChest,
  setSignText,
  smeltResult,
} from '../domain/interact';
import type { Inventory, ItemStack } from '../domain/inventory';
import type { Grant, PanelRecord } from './panel-rules';
import type { ArmorSlot } from './ports';

export function quickTransferChest(
  record: PanelRecord,
  entities: BlockEntities,
  inventory: Inventory,
  side: 'chest' | 'inventory',
  index: number,
): boolean {
  if (record.panel?.kind !== 'chest' || !record.panel.pos) return false;
  const pos = record.panel.pos;
  const chest = ensureChest(entities, pos.x, pos.y, pos.z);
  return side === 'chest'
    ? quickMoveChestToPlayer(chest, index, inventory)
    : quickMovePlayerToChest(inventory, index, chest);
}

export function furnaceQuickMove(
  record: PanelRecord,
  entities: BlockEntities,
  inventory: Inventory,
  from: 'input' | 'fuel' | 'output' | 'inventory',
  inventoryIndex: number | undefined,
): boolean {
  if (record.panel?.kind !== 'furnace' || !record.panel.pos) return false;
  const pos = record.panel.pos;
  const state = ensureFurnace(entities, pos.x, pos.y, pos.z);
  if (from !== 'inventory') {
    const stack = state[from];
    if (!stack) return false;
    const left = inventory.add(stack.itemId, stack.count);
    if (left === stack.count) return false;
    state[from] = left > 0 ? { itemId: stack.itemId, count: left } : null;
    return true;
  }
  if (inventoryIndex === undefined) return false;
  const stack = inventory.slots[inventoryIndex];
  if (!stack) return false;
  const target = smeltResult(stack.itemId) ? 'input' : isFuel(stack.itemId) ? 'fuel' : null;
  if (target === null) return false;
  const current = state[target];
  if (current && current.itemId !== stack.itemId) return false;
  const room = (itemDef(stack.itemId)?.stack ?? DEFAULT_STACK_SIZE) - (current?.count ?? 0);
  const moved = Math.min(room, stack.count);
  if (moved <= 0) return false;
  state[target] = { itemId: stack.itemId, count: (current?.count ?? 0) + moved };
  stack.count -= moved;
  if (stack.count <= 0) inventory.slots[inventoryIndex] = null;
  return true;
}

export function placeCraftingGrid(
  record: PanelRecord,
  inventory: Inventory,
  gridIndex: number,
  inventoryIndex: number,
): boolean {
  const stack = inventory.slots[inventoryIndex];
  if (!stack || gridIndex < 0 || gridIndex >= CRAFTING_GRID_CELLS) return false;
  const cell = record.grid[gridIndex];
  if (cell && cell.itemId !== stack.itemId) return false;
  record.grid[gridIndex] = { itemId: stack.itemId, count: (cell?.count ?? 0) + 1 };
  stack.count -= 1;
  if (stack.count <= 0) inventory.slots[inventoryIndex] = null;
  return true;
}

export function clearCraftingGridSlot(record: PanelRecord, grant: Grant, gridIndex: number): boolean {
  const cell = record.grid[gridIndex];
  if (!cell) return false;
  record.grid[gridIndex] = null;
  grant(cell.itemId, cell.count);
  return true;
}

/** Craft the grid preview; returns the output for the crafted event. */
export function craftFromGrid(record: PanelRecord, grant: Grant): ItemStack | null {
  const match = matchGrid(record.grid.map((c) => c?.itemId ?? null));
  if (!match) return null;
  for (let i = 0; i < CRAFTING_GRID_CELLS; i++) {
    const cell = record.grid[i];
    if (!cell) continue;
    cell.count -= 1;
    if (cell.count <= 0) record.grid[i] = null;
  }
  grant(match.output, match.count);
  return { itemId: match.output, count: match.count };
}

export function saveSignText(record: PanelRecord, entities: BlockEntities, text: string): boolean {
  if (record.panel?.kind !== 'sign' || !record.panel.pos) return false;
  const pos = record.panel.pos;
  setSignText(entities, pos.x, pos.y, pos.z, text);
  return true;
}

/** Equip bag armor; returns the new set, or null when refused. */
export function equipArmorFromBag(inventory: Inventory, armor: ArmorSet, inventoryIndex: number): ArmorSet | null {
  const stack = inventory.slots[inventoryIndex];
  if (!stack) return null;
  const result = equipArmor(armor, stack);
  if (!result.ok) return null;
  inventory.slots[inventoryIndex] = result.displaced ? { ...result.displaced } : null;
  return result.armor;
}

/** Unequip into the bag; returns the new set, or null when refused. */
export function unequipArmorToBag(inventory: Inventory, armor: ArmorSet, slot: ArmorSlot): ArmorSet | null {
  const result = unequipArmor(armor, slot);
  if (!result.removed) return null;
  if (inventory.add(result.removed.itemId, result.removed.count) > 0) return null;
  return result.armor;
}
