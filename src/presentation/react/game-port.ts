import type { ArmorSlot, GamePort } from '../../application/ports';

/**
 * Normalised game port for the shell.
 *
 * The application GamePort declares the Batch 1 methods optional
 * (pre-wiring feature detection), which forced `game()?.method?.()`
 * chains at every call site and conflated "no game yet" with "method
 * not wired". The shell instead adapts once, here:
 * - a missing game becomes a null-object whose required methods are
 *   safe no-ops / refusals (callers never null-check the port itself);
 * - each optional method becomes a required field holding the bound
 *   function or explicit `null` (not wired yet — toast, don't crash).
 *
 * Flag for the application stream: making these required on GamePort
 * itself (with explicit nulls in the stub) would let this adapter
 * shrink to the null-object only.
 */
export interface ShellGamePort {
  readonly present: boolean;
  selectSlot(index: number): void;
  assignHotbar(slot: number, itemId: string): void;
  swapHotbar(a: number, b: number): void;
  clearHotbar(slot: number): void;
  moveInventory(from: number, to: number, count: number | null): boolean;
  tidyInventory(): void;
  giveCreative(itemId: string, inventorySlot: number | null): boolean;
  craft(recipeId: string): boolean;
  craftMany(recipeId: string, times: number): number;
  eatSelected(): boolean;
  respawn(): void;
  toggleFly(): void;
  saveNow(): Promise<boolean>;
  readonly openArmorPanel: (() => void) | null;
  readonly closePanel: (() => void) | null;
  readonly quickTransferChest: ((side: 'chest' | 'inventory', index: number) => boolean) | null;
  readonly furnaceQuickMove:
    | ((from: 'input' | 'fuel' | 'output' | 'inventory', inventoryIndex: number | null) => boolean)
    | null;
  readonly placeCraftingGrid: ((gridIndex: number, inventoryIndex: number) => boolean) | null;
  readonly clearCraftingGridSlot: ((gridIndex: number) => boolean) | null;
  readonly craftFromGrid: (() => boolean) | null;
  readonly saveSignText: ((text: string) => boolean) | null;
  readonly equipArmor: ((inventoryIndex: number) => boolean) | null;
  readonly unequipArmor: ((slot: ArmorSlot) => boolean) | null;
}

const absent: ShellGamePort = {
  present: false,
  selectSlot: () => undefined,
  assignHotbar: () => undefined,
  swapHotbar: () => undefined,
  clearHotbar: () => undefined,
  moveInventory: () => false,
  tidyInventory: () => undefined,
  giveCreative: () => false,
  craft: () => false,
  craftMany: () => 0,
  eatSelected: () => false,
  respawn: () => undefined,
  toggleFly: () => undefined,
  // Nothing loaded => nothing to persist; not a failure.
  saveNow: () => Promise.resolve(true),
  openArmorPanel: null,
  closePanel: null,
  quickTransferChest: null,
  furnaceQuickMove: null,
  placeCraftingGrid: null,
  clearCraftingGridSlot: null,
  craftFromGrid: null,
  saveSignText: null,
  equipArmor: null,
  unequipArmor: null,
};

export function adaptGamePort(game: GamePort | null): ShellGamePort {
  if (game === null) return absent;
  const openArmorPanel = game.openArmorPanel;
  const closePanel = game.closePanel;
  const quickTransferChest = game.quickTransferChest;
  const furnaceQuickMove = game.furnaceQuickMove;
  const placeCraftingGrid = game.placeCraftingGrid;
  const clearCraftingGridSlot = game.clearCraftingGridSlot;
  const craftFromGrid = game.craftFromGrid;
  const saveSignText = game.saveSignText;
  const equipArmor = game.equipArmor;
  const unequipArmor = game.unequipArmor;
  return {
    present: true,
    selectSlot: (index) => game.selectSlot(index),
    assignHotbar: (slot, itemId) => game.assignHotbar(slot, itemId),
    swapHotbar: (a, b) => game.swapHotbar(a, b),
    clearHotbar: (slot) => game.clearHotbar(slot),
    moveInventory: (from, to, count) =>
      count === null ? game.moveInventory(from, to) : game.moveInventory(from, to, count),
    tidyInventory: () => game.tidyInventory(),
    giveCreative: (itemId, slot) =>
      slot === null ? game.giveCreative(itemId) : game.giveCreative(itemId, slot),
    craft: (recipeId) => game.craft(recipeId),
    craftMany: (recipeId, times) => game.craftMany(recipeId, times),
    eatSelected: () => game.eatSelected(),
    respawn: () => game.respawn(),
    toggleFly: () => game.toggleFly(),
    saveNow: () => game.saveNow(),
    openArmorPanel: openArmorPanel ? () => openArmorPanel.call(game) : null,
    closePanel: closePanel ? () => closePanel.call(game) : null,
    quickTransferChest: quickTransferChest
      ? (side, index) => quickTransferChest.call(game, side, index)
      : null,
    furnaceQuickMove: furnaceQuickMove
      ? (from, index) =>
          index === null ? furnaceQuickMove.call(game, from) : furnaceQuickMove.call(game, from, index)
      : null,
    placeCraftingGrid: placeCraftingGrid
      ? (grid, inv) => placeCraftingGrid.call(game, grid, inv)
      : null,
    clearCraftingGridSlot: clearCraftingGridSlot
      ? (grid) => clearCraftingGridSlot.call(game, grid)
      : null,
    craftFromGrid: craftFromGrid ? () => craftFromGrid.call(game) : null,
    saveSignText: saveSignText ? (text) => saveSignText.call(game, text) : null,
    equipArmor: equipArmor ? (index) => equipArmor.call(game, index) : null,
    unequipArmor: unequipArmor ? (slot) => unequipArmor.call(game, slot) : null,
  };
}

/**
 * Call an explicit-null optional method: null = not wired (toast),
 * false = refused (toast), true = done. One place owns that policy.
 */
export function callOptional<Args extends readonly unknown[]>(
  toast: (message: string, kind: 'info' | 'success' | 'error') => void,
  refused: string,
  fn: ((...args: Args) => boolean) | null,
  ...args: Args
): boolean {
  if (fn === null) {
    toast('Not available yet', 'info');
    return false;
  }
  if (!fn(...args)) {
    toast(refused, 'error');
    return false;
  }
  return true;
}
