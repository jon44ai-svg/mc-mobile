import { createStore, type Store } from '@tanstack/react-store';

/** Toast slice: capped, de-duplicated transient messages. */

export type ToastKind = 'info' | 'success' | 'error';

export interface ToastAction {
  readonly label: string;
  readonly onAction: () => void;
}

export interface Toast {
  readonly id: string;
  readonly kind: ToastKind;
  readonly message: string;
  readonly createdAt: number;
  /** 0 = persistent until dismissed or acted on (pruneToasts keeps it). */
  readonly timeoutMs: number;
  readonly action: ToastAction | null;
}

export interface ToastsState {
  readonly toasts: readonly Toast[];
}

export type ToastsStore = Store<ToastsState>;

export const MAX_TOASTS = 4;

/** Toast durations (ms) by severity: errors linger, confirmations flash. */
export const TOAST_MS = {
  flash: 2000,
  unavailable: 2200,
  info: 2500,
  standard: 4000,
  success: 5000,
  hint: 6000,
  error: 8000,
  recovery: 12_000,
} as const;

export function createToastsStore(): ToastsStore {
  return createStore<ToastsState>({ toasts: [] });
}

let toastSeq = 0;

function push(store: ToastsStore, toast: Omit<Toast, 'id' | 'createdAt'>, now: number): string {
  toastSeq += 1;
  const id = `toast-${now}-${toastSeq}`;
  store.setState((prev) => {
    // Collapse an identical still-visible toast instead of stacking dupes
    // (e.g. repeated "Saved" from autosave).
    const withoutDupe = prev.toasts.filter((t) => !(t.message === toast.message && t.kind === toast.kind));
    return { toasts: [...withoutDupe, { ...toast, id, createdAt: now }].slice(-MAX_TOASTS) };
  });
  return id;
}

export function pushToast(
  store: ToastsStore,
  message: string,
  kind: ToastKind = 'info',
  timeoutMs = 4000,
  now: number = Date.now(),
): string {
  return push(store, { message, kind, timeoutMs, action: null }, now);
}

/**
 * Persistent toast with one tappable action (e.g. "Update available" ->
 * Reload). Never auto-expires: the user dismisses it or taps the action,
 * which also dismisses it (see ToastViewport).
 */
export function pushActionToast(store: ToastsStore, message: string, action: ToastAction): string {
  return push(store, { message, kind: 'info', timeoutMs: 0, action }, Date.now());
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
