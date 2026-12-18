import { createStore, type Store } from '@tanstack/react-store';

/** Toast slice: capped, de-duplicated transient messages. */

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
