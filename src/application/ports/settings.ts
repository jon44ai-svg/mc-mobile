import { DEFAULT_RENDER_DISTANCE, RENDER_DISTANCES, type RenderDistance } from '../../config/config';
import type { GameMode } from '../../domain/contracts';

export { RENDER_DISTANCES };
export type { RenderDistance };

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
  /** FPS-over-time graph (rolling window) in the HUD; independent of showFps. */
  showFpsGraph: boolean;
  backend: 'auto' | 'webgpu' | 'webgl';
  /** Local diagnostic log (memory-only; export is explicit). See docs/LOGGING.md. */
  diagnosticsEnabled: boolean;
  /** Death rule: true = keep inventory/armor, false = drop (vanilla). */
  keepInventory: boolean;
  /** Render-window diameter in blocks; applies on next world load. */
  renderDistance: RenderDistance;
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
  showFpsGraph: false,
  backend: 'auto',
  diagnosticsEnabled: true,
  keepInventory: false,
  renderDistance: DEFAULT_RENDER_DISTANCE,
});

const QUALITIES: readonly Settings['quality'][] = ['auto', 'high', 'balanced', 'low'];
const BACKENDS: readonly Settings['backend'][] = ['auto', 'webgpu', 'webgl'];

function clampSetting(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function boolSetting(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function oneOfSetting<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((candidate) => candidate === value) ?? fallback;
}

function renderDistanceSetting(value: unknown): RenderDistance {
  return RENDER_DISTANCES.find((candidate) => candidate === value) ?? DEFAULT_RENDER_DISTANCE;
}

/**
 * Validate/clamp unknown input into complete Settings; the single
 * validation owner for shell persistence and save restore. Never throws.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const src = new Map<string, unknown>(raw !== null && typeof raw === 'object' ? Object.entries(raw) : []);
  const d = DEFAULT_SETTINGS;
  return {
    sensitivity: clampSetting(src.get('sensitivity'), 0.2, 3, d.sensitivity),
    fov: clampSetting(src.get('fov'), 50, 110, d.fov),
    invertY: boolSetting(src.get('invertY'), d.invertY),
    quality: oneOfSetting(src.get('quality'), QUALITIES, d.quality),
    buttonScale: clampSetting(src.get('buttonScale'), 0.7, 1.5, d.buttonScale),
    buttonOpacity: clampSetting(src.get('buttonOpacity'), 0.3, 1, d.buttonOpacity),
    leftHanded: boolSetting(src.get('leftHanded'), d.leftHanded),
    sfxVolume: clampSetting(src.get('sfxVolume'), 0, 1, d.sfxVolume),
    musicVolume: clampSetting(src.get('musicVolume'), 0, 1, d.musicVolume),
    muted: boolSetting(src.get('muted'), d.muted),
    reducedMotion: boolSetting(src.get('reducedMotion'), d.reducedMotion),
    showFps: boolSetting(src.get('showFps'), d.showFps),
    showFpsGraph: boolSetting(src.get('showFpsGraph'), d.showFpsGraph),
    backend: oneOfSetting(src.get('backend'), BACKENDS, d.backend),
    diagnosticsEnabled: boolSetting(src.get('diagnosticsEnabled'), d.diagnosticsEnabled),
    keepInventory: boolSetting(src.get('keepInventory'), d.keepInventory),
    renderDistance: renderDistanceSetting(src.get('renderDistance')),
  };
}

export type WorldPreset = 'normal' | 'flat' | 'island' | 'mountains';

export interface WorldMeta {
  readonly id: string;
  readonly name: string;
  readonly seed: number;
  /** Playable extent in blocks (WORLD_EXTENT for new worlds; legacy worlds keep their old size). */
  readonly size: number;
  readonly preset: WorldPreset;
  readonly mode: GameMode;
  readonly createdAt: number;
  readonly updatedAt: number;
}
