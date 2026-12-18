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
  /** Local diagnostic log (memory-only; export is explicit). See docs/LOGGING.md. */
  diagnosticsEnabled: boolean;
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
  diagnosticsEnabled: true,
});

const QUALITIES: readonly Settings['quality'][] = ['auto', 'high', 'balanced', 'low'];
const BACKENDS: readonly Settings['backend'][] = ['auto', 'webgpu', 'webgl'];

function clampSetting(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function boolSetting(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOfSetting<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * Validate/clamp an unknown value into a complete Settings object.
 * Single owner of settings validation: shell persistence, save-snapshot
 * restore and import all funnel through here (field-by-field degrade to
 * DEFAULT_SETTINGS, never throw).
 */
export function sanitizeSettings(raw: unknown): Settings {
  const src: Record<string, unknown> = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    sensitivity: clampSetting(src['sensitivity'], 0.2, 3, d.sensitivity),
    fov: clampSetting(src['fov'], 50, 110, d.fov),
    invertY: boolSetting(src['invertY'], d.invertY),
    quality: oneOfSetting(src['quality'], QUALITIES, d.quality),
    buttonScale: clampSetting(src['buttonScale'], 0.7, 1.5, d.buttonScale),
    buttonOpacity: clampSetting(src['buttonOpacity'], 0.3, 1, d.buttonOpacity),
    leftHanded: boolSetting(src['leftHanded'], d.leftHanded),
    sfxVolume: clampSetting(src['sfxVolume'], 0, 1, d.sfxVolume),
    musicVolume: clampSetting(src['musicVolume'], 0, 1, d.musicVolume),
    muted: boolSetting(src['muted'], d.muted),
    reducedMotion: boolSetting(src['reducedMotion'], d.reducedMotion),
    showFps: boolSetting(src['showFps'], d.showFps),
    backend: oneOfSetting(src['backend'], BACKENDS, d.backend),
    diagnosticsEnabled: boolSetting(src['diagnosticsEnabled'], d.diagnosticsEnabled),
  };
}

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
  /** Last save attempt failed; progress may not persist until one succeeds. */
  readonly saveFailed: boolean;
  readonly objectives: readonly { readonly id: string; readonly text: string; readonly done: boolean }[];
}

/** A stored save could not be loaded and was quarantined, not overwritten. */
export interface SaveRecoveryInfo {
  readonly worldId: string;
  readonly reason: string;
  readonly detail: string;
}

export interface GameCallbacks {
  onEvent(event: GameEvent): void;
  /** Settings restored from the loaded save snapshot (shell should adopt). */
  onSettingsRestored?(settings: Settings): void;
  /** Save was corrupt/incompatible: quarantined, saving blocked until choice. */
  onSaveRecovery?(info: SaveRecoveryInfo): void;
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
  /** Resolves true when persisted (or nothing to persist yet), false on failure. */
  saveNow(): Promise<boolean>;
  readonly hud: HudState;
}
