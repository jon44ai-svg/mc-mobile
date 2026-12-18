import type { GamePort, HudState, Settings } from '../../application/ports';
import { DEFAULT_STACK_SIZE, INVENTORY_CAPACITY } from '../../config/config';
import { gameModePolicy } from '../../config/game-mode';
import { RECIPES, itemDef } from '../../config/items';
import { assignHotbarItem, clearHotbarSlot, swapHotbarSlots } from '../../domain/hotbar';
import { Inventory, type ItemStack } from '../../domain/inventory';
import { countInInventory } from './crafting';
import type { GameFactoryArgs } from './game-factory';
import { defaultHud } from './stores';

const STUB_HOTBAR: readonly (string | null)[] = [
  'block:grass',
  'block:dirt',
  'block:stone',
  'block:planks',
  'block:log',
  'block:sand',
  'block:glass',
  'block:brick',
  'block:torch',
];

function stack(itemId: string | null, count = DEFAULT_STACK_SIZE): ItemStack | null {
  return itemId ? { itemId, count } : null;
}

/**
 * Stub GamePort for shell preview/tests: a believable HUD snapshot, working
 * hotbar/craft/eat/fly/pause/respawn state transitions, and a painted
 * placeholder scene so the canvas is not a black void. No simulation.
 */
export function createStubGame(args: GameFactoryArgs): Promise<GamePort> {
  const { meta, callbacks } = args;
  const caps = gameModePolicy(meta.mode);
  let disposed = false;

  const inventory: (ItemStack | null)[] = Array.from({ length: INVENTORY_CAPACITY }, () => null);
  const seedItems: readonly (readonly [string, number])[] = [
    ['block:log', 12],
    ['block:planks', 24],
    ['stick', 8],
    ['block:cobble', 32],
    ['block:sand', 16],
    ['coal', 6],
    ['apple', 3],
    ['wood-pickaxe', 1],
  ];
  seedItems.forEach(([itemId, count], i) => {
    inventory[i] = { itemId, count };
  });

  const hotbarStacks = (ids: readonly (string | null)[], inv: readonly (ItemStack | null)[]): (ItemStack | null)[] =>
    ids.map((id) => (id ? stack(id, caps.unlimitedStacks ? DEFAULT_STACK_SIZE : countInInventory(inv, id)) : null));

  let hud: HudState = {
    ...defaultHud(meta.mode),
    hotbar: hotbarStacks(STUB_HOTBAR, inventory),
    inventory,
    backend: 'stub',
    coords: { x: meta.size / 2, y: 24, z: meta.size / 2 },
    targetName: 'Grass',
    targetBreakable: true,
    objectives: [
      { id: 'break', text: 'Break a block', done: false },
      { id: 'place', text: 'Place a block', done: false },
      { id: 'craft', text: 'Craft something', done: false },
    ],
  };

  const emit = (): void => {
    if (!disposed) callbacks.onHud(hud);
  };
  const patch = (partial: Partial<HudState>): void => {
    hud = { ...hud, ...partial };
    emit();
  };

  const paint = (): void => {
    const ctx = args.canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = args.canvas;
    if (width === 0 || height === 0) return;
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#8fc4e8');
    sky.addColorStop(0.62, '#cfe8f7');
    sky.addColorStop(0.62, '#6a9a4f');
    sky.addColorStop(1, '#4a7038');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${meta.name} — shell preview (engine not wired)`, width / 2, height * 0.3);
  };

  const game: GamePort = {
    get hud(): HudState {
      return hud;
    },
    start(): Promise<void> {
      args.canvas.width = args.canvas.clientWidth || 960;
      args.canvas.height = args.canvas.clientHeight || 540;
      paint();
      callbacks.onReady('stub');
      emit();
      return Promise.resolve();
    },
    pause(): void {
      patch({ paused: true });
    },
    resume(): void {
      patch({ paused: false });
    },
    dispose(): void {
      disposed = true;
    },
    selectSlot(index: number): void {
      if (index >= 0 && index < 9) patch({ selectedSlot: index });
    },
    assignHotbar(slot: number, itemId: string): void {
      if (slot < 0 || slot >= 9 || !itemDef(itemId)) return;
      const ids = assignHotbarItem(
        hud.hotbar.map((s) => s?.itemId ?? null),
        slot,
        itemId,
      );
      patch({ hotbar: hotbarStacks(ids, hud.inventory), selectedSlot: slot });
    },
    swapHotbar(a: number, b: number): void {
      const ids = swapHotbarSlots(
        hud.hotbar.map((s) => s?.itemId ?? null),
        a,
        b,
      );
      patch({ hotbar: hotbarStacks(ids, hud.inventory) });
    },
    clearHotbar(slot: number): void {
      const ids = clearHotbarSlot(
        hud.hotbar.map((s) => s?.itemId ?? null),
        slot,
      );
      patch({ hotbar: hotbarStacks(ids, hud.inventory) });
    },
    moveInventory(from: number, to: number, count?: number): boolean {
      const inv = Inventory.deserialize(hud.inventory, INVENTORY_CAPACITY);
      if (!inv.moveSlot(from, to, count)) return false;
      const nextInventory = inv.serialize();
      patch({
        inventory: nextInventory,
        hotbar: hotbarStacks(
          hud.hotbar.map((s) => s?.itemId ?? null),
          nextInventory,
        ),
      });
      return true;
    },
    tidyInventory(): void {
      const inv = Inventory.deserialize(hud.inventory, INVENTORY_CAPACITY);
      if (!inv.tidy()) return;
      patch({ inventory: inv.serialize() });
    },
    giveCreative(itemId: string, inventorySlot?: number): boolean {
      if (!caps.canGiveItems) return false;
      const def = itemDef(itemId);
      if (!def) return false;
      const inv = Inventory.deserialize(hud.inventory, INVENTORY_CAPACITY);
      const placed =
        inventorySlot === undefined
          ? def.stack - inv.add(itemId, def.stack)
          : inv.insertAt(inventorySlot, itemId, def.stack);
      if (placed <= 0) return false;
      const nextInventory = inv.serialize();
      patch({
        inventory: nextInventory,
        hotbar: hotbarStacks(
          hud.hotbar.map((s) => s?.itemId ?? null),
          nextInventory,
        ),
      });
      return true;
    },
    craft(recipeId: string): boolean {
      return game.craftMany(recipeId, 1) === 1;
    },
    craftMany(recipeId: string, times: number): number {
      const recipe = RECIPES.find((r) => r.id === recipeId);
      if (!recipe || !caps.canCraft || !Number.isInteger(times) || times <= 0) return 0;
      const inv = Inventory.deserialize(hud.inventory, INVENTORY_CAPACITY);
      const done = inv.craftMany(recipe.inputs, recipe.output, recipe.count, times);
      if (done === 0) return 0;
      const nextInventory = inv.serialize();
      patch({
        inventory: nextInventory,
        hotbar: hotbarStacks(
          hud.hotbar.map((s) => s?.itemId ?? null),
          nextInventory,
        ),
        objectives: hud.objectives.map((o) => (o.id === 'craft' ? { ...o, done: true } : o)),
      });
      callbacks.onEvent({ type: 'crafted', itemId: recipe.output, count: recipe.count * done });
      return done;
    },
    eatSelected(): boolean {
      const selected = hud.hotbar[hud.selectedSlot];
      const def = selected ? itemDef(selected.itemId) : undefined;
      if (!selected || !def || def.food <= 0) return false;
      if (caps.canEat) {
        const inv = Inventory.deserialize(hud.inventory, INVENTORY_CAPACITY);
        if (!inv.remove(selected.itemId, 1)) return false;
        const nextInventory = inv.serialize();
        patch({
          hunger: Math.min(20, hud.hunger + def.food),
          inventory: nextInventory,
          hotbar: hotbarStacks(
            hud.hotbar.map((s) => s?.itemId ?? null),
            nextInventory,
          ),
        });
      } else {
        patch({ hunger: Math.min(20, hud.hunger + def.food) });
      }
      return true;
    },
    respawn(): void {
      patch({ dead: false, health: 20, hunger: 20 });
      callbacks.onEvent({ type: 'respawned' });
    },
    toggleFly(): void {
      patch({ flying: !hud.flying });
    },
    applySettings(_next: Settings): void {
      // Stub has no simulation to retune; the shell owns settings state.
    },
    saveNow(): Promise<boolean> {
      callbacks.onEvent({ type: 'saved' });
      return Promise.resolve(true);
    },
    // Panel/armor actions are not wired in the shell preview.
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

  return Promise.resolve(game);
}
