import { createStore, type Store } from '@tanstack/react-store';

/**
 * Toast slice: capped, de-duplicated transient messages.
 *
 * Two variants (v0.4.1, Jo's video): `standard` is the noticeable
 * corner card for things the player must see (errors, manual-save
 * confirmation, action prompts); `quiet` is a small, brief corner pill
 * for high-frequency background feedback (autosave every ~5s). A quiet
 * toast must never cover the view centre or crowd out a standard one.
 */

export type ToastKind = 'info' | 'success' | 'error';

export type ToastVariant = 'standard' | 'quiet';

export interface ToastAction {
  readonly label: string;
  readonly onAction: () => void;
}

export interface Toast {
  readonly id: string;
  readonly kind: ToastKind;
  readonly variant: ToastVariant;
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

/**
 * Toast durations (ms) by severity: errors linger, confirmations flash.
 * `autosave` is the quiet pill: at a 5s autosave cadence it is on screen
 * ~20% of play time in a corner, vs ~40% for the old 2s full-width bar.
 * `confirm` is a deliberate user action's receipt (e.g. manual Save now).
 */
export const TOAST_MS = {
  autosave: 1000,
  flash: 2000,
  unavailable: 2200,
  info: 2500,
  confirm: 2500,
  standard: 4000,
  success: 5000,
  hint: 6000,
  error: 8000,
  recovery: 12_000,
} as const;

export function createToastsStore(): ToastsStore {
  return createStore<ToastsState>({ toasts: [] });
}

/** How often ToastViewport prunes expired toasts; bounds overshoot past timeoutMs. */
export const TOAST_PRUNE_INTERVAL_MS = 250;

let toastSeq = 0;

/**
 * Cap the stack, evicting quiet pills before standard toasts: background
 * feedback (autosave) must never push an error/confirmation off screen.
 */
function capToasts(toasts: readonly Toast[]): readonly Toast[] {
  let capped = toasts;
  while (capped.length > MAX_TOASTS) {
    const quietIndex = capped.findIndex((t) => t.variant === 'quiet');
    const evictIndex = quietIndex === -1 ? 0 : quietIndex;
    capped = capped.filter((_, index) => index !== evictIndex);
  }
  return capped;
}

function push(store: ToastsStore, toast: Omit<Toast, 'id' | 'createdAt'>, now: number): string {
  // A quiet repeat never downgrades an identical standard toast already
  // on screen (autosave firing while the manual-save confirmation shows).
  if (toast.variant === 'quiet') {
    const visibleStandard = store
      .get()
      .toasts.find((t) => t.variant === 'standard' && t.message === toast.message && t.kind === toast.kind);
    if (visibleStandard) return visibleStandard.id;
  }
  toastSeq += 1;
  const id = `toast-${now}-${toastSeq}`;
  store.setState((prev) => {
    // Collapse an identical still-visible toast instead of stacking dupes
    // (e.g. repeated "World saved" from autosave refreshes the one pill;
    // a standard manual-save confirmation replaces the quiet pill).
    const withoutDupe = prev.toasts.filter((t) => !(t.message === toast.message && t.kind === toast.kind));
    return { toasts: capToasts([...withoutDupe, { ...toast, id, createdAt: now }]) };
  });
  return id;
}

export function pushToast(
  store: ToastsStore,
  message: string,
  kind: ToastKind = 'info',
  timeoutMs: number = TOAST_MS.standard,
  now: number = Date.now(),
): string {
  return push(store, { message, kind, variant: 'standard', timeoutMs, action: null }, now);
}

/**
 * Quiet corner pill for high-frequency background feedback (autosave):
 * success kind and TOAST_MS.autosave duration are fixed by the variant —
 * anything needing a different kind/duration is a standard toast.
 * Dedupes against itself and yields to an identical standard toast.
 */
export function pushQuietToast(store: ToastsStore, message: string, now: number = Date.now()): string {
  return push(store, { message, kind: 'success', variant: 'quiet', timeoutMs: TOAST_MS.autosave, action: null }, now);
}

/**
 * Persistent toast with one tappable action (e.g. "Update available" ->
 * Reload). Never auto-expires: the user dismisses it or taps the action,
 * which also dismisses it (see ToastViewport).
 */
export function pushActionToast(store: ToastsStore, message: string, action: ToastAction): string {
  return push(store, { message, kind: 'info', variant: 'standard', timeoutMs: 0, action }, Date.now());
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
