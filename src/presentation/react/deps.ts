import { createContext, useContext } from 'react';

import type { IWorldStore } from '../../domain/contracts';
import { EventLog } from '../../infrastructure/logging/event-log';
import { browserStorage, createSettingsStore, type KeyValueStorage, type SettingsStore } from '../settings-store';
import { createStubGame, type GameFactory } from './game-factory';
import {
  createHudStore,
  createSessionStore,
  createToastsStore,
  type HudStore,
  type SessionStore,
  type ToastsStore,
} from './stores';
import { LocalStorageWorldStore, MemoryWorldStore, WorldsRepository } from './worlds';

/**
 * Composition root for the shell: every dependency a screen needs, created
 * once and injected via context. The integrator overrides `gameFactory`
 * (real Game) and optionally `worldStore` (IndexedDB adapter) — nothing
 * else in the shell changes.
 */
export interface ShellDeps {
  readonly settings: SettingsStore;
  readonly session: SessionStore;
  readonly hud: HudStore;
  readonly toasts: ToastsStore;
  readonly worlds: WorldsRepository;
  /** Local diagnostic log; export only via explicit user action. */
  readonly log: EventLog;
  readonly gameFactory: GameFactory;
  /** True while the stub factory is in use, so the UI can say so honestly. */
  readonly isStubFactory: boolean;
}

export interface ShellDepsOverrides {
  readonly storage?: KeyValueStorage | null;
  readonly worldStore?: IWorldStore;
  readonly gameFactory?: GameFactory;
}

export function createShellDeps(overrides: ShellDepsOverrides = {}): ShellDeps {
  const storage = overrides.storage === undefined ? browserStorage() : overrides.storage;
  const worldStore = overrides.worldStore ?? (storage ? new LocalStorageWorldStore(storage) : new MemoryWorldStore());
  const settings = createSettingsStore(storage);
  const log = new EventLog({ enabled: settings.get().diagnosticsEnabled });
  // Toggling diagnostics off clears the buffer (real opt-out, see EventLog).
  settings.subscribe((next) => log.setEnabled(next.diagnosticsEnabled));
  return {
    settings,
    log,
    session: createSessionStore(),
    hud: createHudStore(),
    toasts: createToastsStore(),
    worlds: new WorldsRepository(storage, worldStore),
    gameFactory: overrides.gameFactory ?? createStubGame,
    isStubFactory: overrides.gameFactory === undefined,
  };
}

export const ShellContext = createContext<ShellDeps | null>(null);

export function useShell(): ShellDeps {
  const deps = useContext(ShellContext);
  if (!deps) throw new Error('useShell must be used inside <ShellContext.Provider>');
  return deps;
}
