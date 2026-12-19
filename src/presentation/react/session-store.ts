import { createStore, type Store } from '@tanstack/react-store';

import type { WorldMeta } from '../../application/ports';
import {
  initialShellUi,
  phaseOf,
  transitionShell,
  type SessionPhase,
  type ShellEvent,
  type ShellUiState,
} from './shell-fsm';
import { keepMigratedSize } from './worlds/meta';

export type { SessionPhase };

/**
 * Session slice. `ui` (the shell FSM) is the single source of truth;
 * `phase`, `fatal` and `currentWorldId` are derived mirrors kept for
 * existing readers and written ONLY by dispatchShell — never directly.
 */
export interface SessionState {
  readonly ui: ShellUiState;
  readonly phase: SessionPhase;
  readonly worlds: readonly WorldMeta[];
  readonly currentWorldId: string | null;
  readonly worldsLoaded: boolean;
  readonly backend: string | null;
  readonly fatal: string | null;
}

export type SessionStore = Store<SessionState>;

export function createSessionStore(): SessionStore {
  return createStore<SessionState>({
    ui: initialShellUi,
    phase: 'title',
    worlds: [],
    currentWorldId: null,
    worldsLoaded: false,
    backend: null,
    fatal: null,
  });
}

/** The only writer of ui/phase/fatal/currentWorldId. */
export function dispatchShell(store: SessionStore, event: ShellEvent): ShellUiState {
  let next: ShellUiState = store.state.ui;
  store.setState((prev) => {
    next = transitionShell(prev.ui, event);
    if (next === prev.ui) return prev;
    return {
      ...prev,
      ui: next,
      phase: phaseOf(next),
      fatal: next.kind === 'error' ? next.message : null,
      currentWorldId: next.kind === 'title' ? null : next.worldId,
    };
  });
  return next;
}

export function setFatal(store: SessionStore, fatal: string | null): void {
  dispatchShell(store, fatal === null ? { type: 'FATAL_DISMISSED' } : { type: 'FATAL', message: fatal });
}

function sortedByRecent(worlds: readonly WorldMeta[]): WorldMeta[] {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh copy
  return [...worlds].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function setWorlds(store: SessionStore, worlds: readonly WorldMeta[]): void {
  store.setState((prev) => ({ ...prev, worlds: sortedByRecent(worlds), worldsLoaded: true }));
}

export function upsertWorld(store: SessionStore, incoming: WorldMeta): void {
  store.setState((prev) => {
    const meta = keepMigratedSize(
      prev.worlds.find((w) => w.id === incoming.id),
      incoming,
    );
    return {
      ...prev,
      worlds: sortedByRecent([meta, ...prev.worlds.filter((w) => w.id !== meta.id)]),
      worldsLoaded: true,
    };
  });
}

export function removeWorldFromSession(store: SessionStore, id: string): void {
  store.setState((prev) => ({ ...prev, worlds: prev.worlds.filter((w) => w.id !== id) }));
}

export function setBackend(store: SessionStore, backend: string | null): void {
  store.setState((prev) => ({ ...prev, backend }));
}

/** Most recently played/updated world, for the title screen Continue button. */
export function mostRecentWorld(worlds: readonly WorldMeta[]): WorldMeta | null {
  return worlds[0] ?? null;
}
