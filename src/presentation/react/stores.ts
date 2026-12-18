import { createStore, type Store } from '@tanstack/react-store';

import type { HudState, WorldMeta } from '../../application/ports';
import type { GameMode } from '../../domain/contracts';

/**
 * Shell store slices (TanStack Store). Factories, not singletons, so tests
 * and stories get isolated state; the composition root (deps.ts) creates the
 * one app instance and injects it via React context.
 *
 * Rules: HUD writes are throttled snapshots from the game (never per-frame),
 * components select narrow slices with useSelector, actions are plain
 * functions taking the store (keeps the 0.11 API surface we depend on tiny).
 */

export type SessionPhase = 'title' | 'loading' | 'playing' | 'paused' | 'dead' | 'error';

export interface SessionState {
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
    phase: 'title',
    worlds: [],
    currentWorldId: null,
    worldsLoaded: false,
    backend: null,
    fatal: null,
  });
}

export function setWorlds(store: SessionStore, worlds: readonly WorldMeta[]): void {
  // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh copy
  const sorted = [...worlds].sort((a, b) => b.updatedAt - a.updatedAt);
  store.setState((prev) => ({ ...prev, worlds: sorted, worldsLoaded: true }));
}

export function upsertWorld(store: SessionStore, meta: WorldMeta): void {
  store.setState((prev) => ({
    ...prev,
    // oxlint-disable-next-line unicorn/no-array-sort -- sorting a fresh array
    worlds: [meta, ...prev.worlds.filter((w) => w.id !== meta.id)].sort((a, b) => b.updatedAt - a.updatedAt),
    worldsLoaded: true,
  }));
}

export function removeWorldFromSession(store: SessionStore, id: string): void {
  store.setState((prev) => ({
    ...prev,
    worlds: prev.worlds.filter((w) => w.id !== id),
    currentWorldId: prev.currentWorldId === id ? null : prev.currentWorldId,
  }));
}

export function setPhase(store: SessionStore, phase: SessionPhase, currentWorldId?: string | null): void {
  store.setState((prev) => ({
    ...prev,
    phase,
    currentWorldId: currentWorldId === undefined ? prev.currentWorldId : currentWorldId,
  }));
}

export function setFatal(store: SessionStore, fatal: string | null): void {
  store.setState((prev) => ({ ...prev, fatal, phase: fatal ? 'error' : prev.phase }));
}

export function setBackend(store: SessionStore, backend: string | null): void {
  store.setState((prev) => ({ ...prev, backend }));
}

/** Most recently played/updated world, for the title screen Continue button. */
export function mostRecentWorld(worlds: readonly WorldMeta[]): WorldMeta | null {
  return worlds[0] ?? null;
}

// ---------------------------------------------------------------- HUD slice

export function defaultHud(mode: GameMode = 'creative'): HudState {
  return {
    mode,
    selectedSlot: 0,
    hotbar: Array.from({ length: 9 }, () => null),
    inventory: Array.from({ length: 36 }, () => null),
    health: 20,
    hunger: 20,
    fps: 0,
    backend: '—',
    coords: { x: 0, y: 0, z: 0 },
    yaw: 0,
    timeOfDay: 0.32,
    targetName: null,
    targetBreakable: false,
    crackProgress: 0,
    flying: false,
    paused: false,
    dead: false,
    saveFailed: false,
    objectives: [],
    panel: null,
    // armor/armorPoints stay absent until the game reports them, so the
    // armor UI stays hidden pre-wiring instead of showing dead controls.
    bowDraw: null,
    keepInventory: false,
  };
}

export type HudStore = Store<HudState>;

export function createHudStore(mode: GameMode = 'creative'): HudStore {
  return createStore<HudState>(defaultHud(mode));
}

export function setHud(store: HudStore, hud: HudState): void {
  store.setState(() => hud);
}

// -------------------------------------------------------------- Toast slice

export type ToastKind = 'info' | 'success' | 'error';

export interface Toast {
  readonly id: string;
  readonly kind: ToastKind;
  readonly message: string;
  readonly createdAt: number;
  readonly timeoutMs: number;
}

export interface ToastsState {
  readonly toasts: readonly Toast[];
}

export type ToastsStore = Store<ToastsState>;

export const MAX_TOASTS = 4;

export function createToastsStore(): ToastsStore {
  return createStore<ToastsState>({ toasts: [] });
}

let toastSeq = 0;

export function pushToast(
  store: ToastsStore,
  message: string,
  kind: ToastKind = 'info',
  timeoutMs = 4000,
  now: number = Date.now(),
): string {
  toastSeq += 1;
  const id = `toast-${now}-${toastSeq}`;
  store.setState((prev) => {
    // Collapse an identical still-visible toast instead of stacking dupes
    // (e.g. repeated "Saved" from autosave).
    const withoutDupe = prev.toasts.filter((t) => !(t.message === message && t.kind === kind));
    return { toasts: [...withoutDupe, { id, kind, message, createdAt: now, timeoutMs }].slice(-MAX_TOASTS) };
  });
  return id;
}

export function dismissToast(store: ToastsStore, id: string): void {
  store.setState((prev) => ({ toasts: prev.toasts.filter((t) => t.id !== id) }));
}

export function pruneToasts(store: ToastsStore, now: number = Date.now()): void {
  store.setState((prev) => {
    const alive = prev.toasts.filter((t) => t.timeoutMs <= 0 || now - t.createdAt < t.timeoutMs);
    return alive.length === prev.toasts.length ? prev : { toasts: alive };
  });
}
