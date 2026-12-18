import type { GameCallbacks, GamePort, HudState, Settings, WorldMeta } from '../../application/ports';
import { RECIPES, itemDef } from '../../config/items';
import { assignHotbarItem, clearHotbarSlot, swapHotbarSlots } from '../../domain/hotbar';
import { Inventory, type ItemStack } from '../../domain/inventory';
import type { DiagnosticLogPort } from '../../domain/logging';
import { countInInventory } from './crafting';
import { defaultHud } from './stores';

/**
 * The seam between the React shell and the imperative game.
 *
 * The shell owns the canvas + touch layer elements (rendered by GameScreen)
 * and hands them to the factory; the integrator's factory constructs the
 * real Game behind GamePort. Until then `createStubGame` (below) lets the
 * shell run standalone for preview/tests.
 *
 * Integration contract for the real factory:
 * - Wire input against `layer` (look/joystick) and the HUD buttons the shell
 *   renders with legacy ids #btnJump/#btnBreak/#btnPlace/#joyBase/#joyKnob,
 *   or extend GamePort with input intents — GamePort currently has no
 *   jump/break/place methods, so those buttons are presentational shells.
 * - Emit onHud throttled (discrete changes immediately, fps/coords ~4 Hz),
 *   never per frame; call onPauseRequest for Esc/pointer-lock exit.
 * - dispose() must be idempotent and remove every listener it added.
 */
export interface GameFactoryArgs {
  readonly canvas: HTMLCanvasElement;
  readonly layer: HTMLElement;
  readonly meta: WorldMeta;
  readonly settings: Settings;
  readonly callbacks: GameCallbacks;
  /** Diagnostic log port (attempts/outcomes/errors). Optional for stubs/tests. */
  readonly log?: DiagnosticLogPort;
}

export type GameFactory = (args: GameFactoryArgs) => Promise<GamePort>;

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

function stack(itemId: string | null, count = 64): ItemStack | null {
  return itemId ? { itemId, count } : null;
}

/**
 * Stub GamePort for shell preview/tests: a believable HUD snapshot, working
 * hotbar/craft/eat/fly/pause/respawn state transitions, and a painted
 * placeholder scene so the canvas is not a black void. No simulation.
 */
export function createStubGame(args: GameFactoryArgs): Promise<GamePort> {
  const { meta, callbacks } = args;
  let settings = args.settings;
  let disposed = false;

  const inventory: (ItemStack | null)[] = Array.from({ length: 36 }, () => null);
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
    ids.map((id) => (id ? stack(id, meta.mode === 'creative' ? 64 : countInInventory(inv, id)) : null));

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
    void settings;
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
      const inv = Inventory.deserialize(hud.inventory, 36);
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
      const inv = Inventory.deserialize(hud.inventory, 36);
      if (!inv.tidy()) return;
      patch({ inventory: inv.serialize() });
    },
    giveCreative(itemId: string, inventorySlot?: number): boolean {
      if (hud.mode !== 'creative') return false;
      const def = itemDef(itemId);
      if (!def) return false;
      const inv = Inventory.deserialize(hud.inventory, 36);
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
      if (!recipe || hud.mode === 'creative' || !Number.isInteger(times) || times <= 0) return 0;
      const inv = Inventory.deserialize(hud.inventory, 36);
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
      if (hud.mode === 'survival') {
        const inv = Inventory.deserialize(hud.inventory, 36);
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
    applySettings(next: Settings): void {
      settings = next;
    },
    saveNow(): Promise<boolean> {
      callbacks.onEvent({ type: 'saved' });
      return Promise.resolve(true);
    },
  };

  return Promise.resolve(game);
}
