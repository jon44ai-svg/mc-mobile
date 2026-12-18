import type { GameMode } from '../../domain/contracts';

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
  /**
   * Batch 1 death rule: true = keep inventory/armor on death, false =
   * drop them (vanilla default). Applied via applySettings like the rest.
   */
  keepInventory: boolean;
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
  keepInventory: false,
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
    keepInventory: boolSetting(src['keepInventory'], d.keepInventory),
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
