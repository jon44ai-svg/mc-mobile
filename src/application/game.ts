import type { IWorldStore } from '../domain/contracts';
import type { MobKind } from '../domain/entities';
import type { DiagnosticLogPort } from '../domain/logging';
import type { Player } from '../domain/player';
import type { World } from '../domain/world';
import {
  assignHotbarAction,
  clearHotbarAction,
  craftManyAction,
  eatSelectedAction,
  giveCreativeAction,
  moveInventoryAction,
  selectSlotAction,
  swapHotbarAction,
  tidyInventoryAction,
} from './bag-actions';
import { emitHud } from './events';
import { createGameState, type GameArgs, type GameState } from './game-state';
import { applySettings, disposeGame, pauseGame, respawnPlayer, resumeGame, toggleFly } from './lifecycle';
import {
  clearCraftingGridSlotAction,
  closePanelAction,
  craftFromGridAction,
  equipArmorAction,
  furnaceQuickMoveAction,
  openArmorPanelAction,
  placeCraftingGridAction,
  quickTransferChestAction,
  saveSignTextAction,
  unequipArmorAction,
} from './panel-actions';
import type { ArmorSlot, GameCallbacks, GamePort, HudState, Settings, WorldMeta } from './ports';
import { saveNow } from './save-game';
import { startGame } from './startup';

export type { GameArgs } from './game-state';

/**
 * One mounted world behind GamePort. Identity/lifecycle only: all
 * state lives in an explicit GameState record and all behavior in
 * module functions over it. Constructor takes every dependency up
 * front and does no I/O; start() is the async lifecycle step the
 * shell drives (load save, create renderer), gated by the session
 * and save FSMs.
 */
export class Game implements GamePort {
  readonly #state: GameState;

  constructor(args: GameArgs) {
    this.#state = createGameState(args);
    emitHud(this.#state);
  }

  get hud(): HudState {
    const hud = this.#state.hud;
    if (!hud) throw new Error('hud is built in the constructor');
    return hud;
  }

  get world(): World | null {
    return this.#state.world;
  }

  get player(): Player | null {
    return this.#state.player;
  }

  start(): Promise<void> {
    return startGame(this.#state);
  }

  pause(): void {
    pauseGame(this.#state);
  }

  resume(): void {
    resumeGame(this.#state);
  }

  dispose(): void {
    disposeGame(this.#state);
  }

  selectSlot(index: number): void {
    selectSlotAction(this.#state, index);
  }

  assignHotbar(slot: number, itemId: string): void {
    assignHotbarAction(this.#state, slot, itemId);
  }

  swapHotbar(a: number, b: number): void {
    swapHotbarAction(this.#state, a, b);
  }

  clearHotbar(slot: number): void {
    clearHotbarAction(this.#state, slot);
  }

  moveInventory(from: number, to: number, count?: number): boolean {
    return moveInventoryAction(this.#state, from, to, count);
  }

  tidyInventory(): void {
    tidyInventoryAction(this.#state);
  }

  giveCreative(itemId: string, inventorySlot?: number): boolean {
    return giveCreativeAction(this.#state, itemId, inventorySlot);
  }

  craft(recipeId: string): boolean {
    return this.craftMany(recipeId, 1) === 1;
  }

  craftMany(recipeId: string, times: number): number {
    return craftManyAction(this.#state, recipeId, times);
  }

  eatSelected(): boolean {
    return eatSelectedAction(this.#state);
  }

  respawn(): void {
    respawnPlayer(this.#state);
  }

  toggleFly(): void {
    toggleFly(this.#state);
  }

  applySettings(settings: Settings): void {
    applySettings(this.#state, settings);
  }

  saveNow(): Promise<boolean> {
    return saveNow(this.#state);
  }

  openArmorPanel(): void {
    openArmorPanelAction(this.#state);
  }

  closePanel(): void {
    closePanelAction(this.#state);
  }

  quickTransferChest(side: 'chest' | 'inventory', index: number): boolean {
    return quickTransferChestAction(this.#state, side, index);
  }

  furnaceQuickMove(from: 'input' | 'fuel' | 'output' | 'inventory', inventoryIndex?: number): boolean {
    return furnaceQuickMoveAction(this.#state, from, inventoryIndex);
  }

  placeCraftingGrid(gridIndex: number, inventoryIndex: number): boolean {
    return placeCraftingGridAction(this.#state, gridIndex, inventoryIndex);
  }

  clearCraftingGridSlot(gridIndex: number): boolean {
    return clearCraftingGridSlotAction(this.#state, gridIndex);
  }

  craftFromGrid(): boolean {
    return craftFromGridAction(this.#state);
  }

  saveSignText(text: string): boolean {
    return saveSignTextAction(this.#state, text);
  }

  equipArmor(inventoryIndex: number): boolean {
    return equipArmorAction(this.#state, inventoryIndex);
  }

  unequipArmor(slot: ArmorSlot): boolean {
    return unequipArmorAction(this.#state, slot);
  }

  // Capture staging hooks for release-media (scripts/capture-media.ts
  // via window.__voxel); not part of GamePort, never called by shell.
  setTimeOfDay(time: number): void {
    this.#state.clock.setTime(time);
    this.#state.hasPausedFrameRendered = false;
    emitHud(this.#state);
  }

  spawnMob(kind: MobKind, pos: { x: number; y: number; z: number }): boolean {
    if (!this.#state.mobs) return false;
    this.#state.mobs.spawn(kind, pos, this.#state.rng.mobs);
    return true;
  }

  get mobCount(): number {
    return this.#state.mobs?.count() ?? 0;
  }
}

/** Factory the shell injects: real game behind GamePort. */
export function createRealGame(store: IWorldStore) {
  return (args: {
    canvas: HTMLCanvasElement;
    layer: HTMLElement;
    meta: WorldMeta;
    settings: Settings;
    callbacks: GameCallbacks;
    log?: DiagnosticLogPort;
  }): Promise<GamePort> => {
    const game = new Game({ ...args, store });
    window.__voxel = game;
    return Promise.resolve(game);
  };
}
