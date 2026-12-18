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
export const SETTINGS_VERSION = 1;

export type SettingsStore = Store<Settings>;

/**
 * Migrate a persisted payload to current Settings.
 * v1: `{ version: 1, settings: {...} }`; v0/legacy: the flat settings object.
 * Anything else (including a future version we do not understand, whose
 * nested `settings` we still best-effort sanitize) yields valid settings.
 */
export function migrateSettings(raw: unknown): Settings {
  if (raw !== null && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if ('settings' in obj) return sanitizeSettings(obj['settings']);
  }
  return sanitizeSettings(raw);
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
