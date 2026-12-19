import { createStore, type Store } from '@tanstack/react-store';

import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from '../application/ports';

export { sanitizeSettings };

/**
 * Persisted settings (TanStack Store).
 *
 * Pure factory + hand-rolled validation/migration so it is testable in Node:
 * storage is an injected minimal port, never a direct `localStorage` read.
 * Unknown / legacy / corrupt payloads degrade field-by-field to
 * DEFAULT_SETTINGS instead of throwing at boot.
 */

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SETTINGS_STORAGE_KEY = 'voxel-sandbox:settings';
export const SETTINGS_VERSION = 2;

export type SettingsStore = Store<Settings>;

/**
 * Migrate a persisted payload to current Settings.
 * v2: `{ version: 2, settings: {...} }`; v1 same shape, older version;
 * v0/legacy: the flat settings object. Anything else (including a
 * future version we do not understand, whose nested `settings` we
 * still best-effort sanitize) yields valid settings.
 *
 * v1 -> v2 heal: a legacy payload with sfxVolume exactly 0 is raised
 * to the audible default once. The default was never 0 (0.8 since
 * settings shipped), hit feedback was silent, and the mute toggle is
 * the intended silence control — a persisted legacy 0 is
 * indistinguishable from an accidental slider drag, and Jo's metrics
 * export showed exactly that state. From v2 on, an explicit 0 is
 * recorded under the new version and preserved as-is.
 */
export function migrateSettings(raw: unknown): Settings {
  if (raw !== null && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if ('settings' in obj) {
      const settings = sanitizeSettings(obj['settings']);
      const version = typeof obj['version'] === 'number' ? obj['version'] : 0;
      return version >= SETTINGS_VERSION ? settings : healLegacySilentSfx(settings);
    }
  }
  return healLegacySilentSfx(sanitizeSettings(raw));
}

function healLegacySilentSfx(settings: Settings): Settings {
  return settings.sfxVolume === 0 ? { ...settings, sfxVolume: DEFAULT_SETTINGS.sfxVolume } : settings;
}

export function serializeSettings(settings: Settings): string {
  return JSON.stringify({ version: SETTINGS_VERSION, settings: sanitizeSettings(settings) });
}

export function loadSettings(storage: KeyValueStorage | null): Settings {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const text = storage.getItem(SETTINGS_STORAGE_KEY);
    if (!text) return { ...DEFAULT_SETTINGS };
    return migrateSettings(JSON.parse(text) as unknown);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Create the settings store. When storage is supplied, every change is
 * persisted (versioned JSON); write failures (quota/private mode) are
 * swallowed — settings must never crash the shell.
 */
export function createSettingsStore(storage: KeyValueStorage | null = null): SettingsStore {
  const store = createStore<Settings>(loadSettings(storage));
  if (storage) {
    store.subscribe((settings) => {
      try {
        storage.setItem(SETTINGS_STORAGE_KEY, serializeSettings(settings));
      } catch {
        /* persistence is best-effort */
      }
    });
  }
  return store;
}

export function updateSettings(store: SettingsStore, patch: Partial<Settings>): void {
  store.setState((prev) => sanitizeSettings({ ...prev, ...patch }));
}

export function resetSettings(store: SettingsStore): void {
  store.setState(() => ({ ...DEFAULT_SETTINGS }));
}

/** Browser localStorage behind the port, or null when unavailable/blocked. */
export function browserStorage(): KeyValueStorage | null {
  try {
    const storage = globalThis.localStorage;
    const probe = '__voxel_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}
