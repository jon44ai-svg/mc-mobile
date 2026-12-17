import type { GameEvent, GameMode } from '../domain/contracts';
import type { ItemStack } from '../domain/inventory';

/** User settings layered over CONFIG defaults; persisted by the shell. */
export interface Settings {
  sensitivity: number;
  fov: number;
  invertY: boolean;
  quality: 'auto' | 'high' | 'balanced' | 'low';
  buttonScale: number;
  buttonOpacity: number;
  leftHanded: boolean;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  reducedMotion: boolean;
  showFps: boolean;
  backend: 'auto' | 'webgpu' | 'webgl';
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  sensitivity: 1,
  fov: 75,
  invertY: false,
  quality: 'auto',
  buttonScale: 1,
  buttonOpacity: 0.85,
  leftHanded: false,
  sfxVolume: 0.8,
  musicVolume: 0.5,
  muted: false,
  reducedMotion: false,
  showFps: false,
  backend: 'auto',
});

export type WorldPreset = 'normal' | 'flat' | 'island' | 'mountains';

export interface WorldMeta {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  readonly size: number;
  readonly preset: WorldPreset;
  readonly mode: GameMode;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** HUD-facing snapshot; emitted throttled, never per frame. */
export interface HudState {
  readonly mode: GameMode;
  readonly selectedSlot: number;
  readonly hotbar: readonly (ItemStack | null)[];
  readonly inventory: readonly (ItemStack | null)[];
  readonly health: number;
  readonly hunger: number;
  readonly fps: number;
  readonly backend: string;
  readonly coords: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;
  readonly timeOfDay: number;
  readonly targetName: string | null;
  readonly targetBreakable: boolean;
  readonly crackProgress: number;
  readonly flying: boolean;
  readonly paused: boolean;
  readonly dead: boolean;
  readonly objectives: readonly { readonly id: string; readonly text: string; readonly done: boolean }[];
}

export interface GameCallbacks {
  onEvent(event: GameEvent): void;
  onHud(state: HudState): void;
  onPauseRequest(): void;
  onReady(backend: string): void;
  onFatal(error: unknown): void;
}

/** What the React shell may call on the imperative game. */
export interface GamePort {
  start(): Promise<void>;
  pause(): void;
  resume(): void;
  dispose(): void;
  selectSlot(index: number): void;
  /** Assign a shortcut; an already-assigned item swaps slots (no duplicates). */
  assignHotbar(slot: number, itemId: string): void;
  swapHotbar(a: number, b: number): void;
  clearHotbar(slot: number): void;
  /** Move/split/merge/swap inventory stacks; false = refused, no mutation. */
  moveInventory(from: number, to: number, count?: number): boolean;
  /** Merge partial stacks and compact gaps. */
  tidyInventory(): void;
  /** Creative only: put a full stack in a slot (or first fit); false in survival. */
  giveCreative(itemId: string, inventorySlot?: number): boolean;
  craft(recipeId: string): boolean;
  /** Craft up to `times`; returns how many crafts actually happened. */
  craftMany(recipeId: string, times: number): number;
  eatSelected(): boolean;
  respawn(): void;
  toggleFly(): void;
  applySettings(settings: Settings): void;
  saveNow(): Promise<void>;
  readonly hud: HudState;
}
