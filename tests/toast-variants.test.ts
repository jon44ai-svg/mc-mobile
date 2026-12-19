import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createShellDeps } from '../src/presentation/react/deps';
import { createGameCallbacks } from '../src/presentation/react/game-callbacks';
import { initialShellUi } from '../src/presentation/react/shell-fsm';
import {
  MAX_TOASTS,
  TOAST_MS,
  createToastsStore,
  pruneToasts,
  pushQuietToast,
  pushToast,
} from '../src/presentation/react/stores';

/**
 * v0.4.1 toast fix (Jo's video): "World saved" was a ~92%-width centred
 * bar for ~2s of every 5s autosave. Autosave is now a small, brief,
 * corner quiet pill; manual save and errors stay standard corner cards.
 */

const shellCss = readFileSync(join(process.cwd(), 'src/presentation/react/shell.css'), 'utf8');

function cssRule(selector: string): string {
  const escaped = selector.replaceAll('.', '\\.');
  const match = shellCss.match(new RegExp(`${escaped} \\{([^}]*)\\}`));
  if (!match?.[1]) throw new Error(`CSS rule not found: ${selector}`);
  return match[1];
}

describe('quiet toast variant (autosave pill)', () => {
  it('defaults to a brief success pill, far shorter than a standard flash', () => {
    const store = createToastsStore();
    pushQuietToast(store, 'World saved', 0);
    const [toast] = store.get().toasts;
    expect(toast?.variant).toBe('quiet');
    expect(toast?.timeoutMs).toBe(TOAST_MS.autosave);
    expect(TOAST_MS.autosave).toBeLessThanOrEqual(1200);
    pruneToasts(store, TOAST_MS.autosave);
    expect(store.get().toasts).toHaveLength(0);
  });

  it('repeated autosaves refresh one pill instead of stacking', () => {
    const store = createToastsStore();
    pushQuietToast(store, 'World saved', 0);
    pushQuietToast(store, 'World saved', 5000);
    expect(store.get().toasts).toHaveLength(1);
    expect(store.get().toasts[0]?.createdAt).toBe(5000);
  });

  it('a standard manual-save confirmation replaces the quiet pill', () => {
    const store = createToastsStore();
    pushQuietToast(store, 'World saved', 0);
    pushToast(store, 'World saved', 'success', TOAST_MS.confirm, 100);
    expect(store.get().toasts).toHaveLength(1);
    expect(store.get().toasts[0]?.variant).toBe('standard');
    expect(store.get().toasts[0]?.timeoutMs).toBe(TOAST_MS.confirm);
  });

  it('a quiet autosave never downgrades a visible standard confirmation', () => {
    const store = createToastsStore();
    const manualId = pushToast(store, 'World saved', 'success', TOAST_MS.confirm, 0);
    const quietId = pushQuietToast(store, 'World saved', 100);
    expect(quietId).toBe(manualId);
    expect(store.get().toasts).toHaveLength(1);
    expect(store.get().toasts[0]?.variant).toBe('standard');
    expect(store.get().toasts[0]?.createdAt).toBe(0);
  });

  it('quiet pills are evicted before standard toasts at the cap', () => {
    const store = createToastsStore();
    pushQuietToast(store, 'World saved', 0);
    for (let i = 0; i < MAX_TOASTS; i++) pushToast(store, `error ${i}`, 'error', TOAST_MS.error, 10 + i);
    const toasts = store.get().toasts;
    expect(toasts).toHaveLength(MAX_TOASTS);
    expect(toasts.every((t) => t.variant === 'standard')).toBe(true);
  });

  it('a quiet pill cannot push a standard toast off a full stack', () => {
    const store = createToastsStore();
    for (let i = 0; i < MAX_TOASTS; i++) pushToast(store, `error ${i}`, 'error', TOAST_MS.error, i);
    pushQuietToast(store, 'World saved', 100);
    const toasts = store.get().toasts;
    expect(toasts).toHaveLength(MAX_TOASTS);
    expect(toasts.filter((t) => t.variant === 'standard')).toHaveLength(MAX_TOASTS);
  });
});

function createCallbacksHarness() {
  const deps = createShellDeps({ storage: null });
  const gameCallbacks = createGameCallbacks({
    deps,
    isCancelled: () => false,
    currentUi: () => initialShellUi,
    pauseGame: () => undefined,
  });
  return { deps, gameCallbacks };
}

describe('saved event call site (autosave vs manual vs failure)', () => {
  it("'saved' raises only the quiet pill", () => {
    const { deps, gameCallbacks } = createCallbacksHarness();
    gameCallbacks.onEvent({ type: 'saved' });
    const [toast] = deps.toasts.get().toasts;
    expect(toast?.message).toBe('World saved');
    expect(toast?.variant).toBe('quiet');
    expect(toast?.timeoutMs).toBe(TOAST_MS.autosave);
  });

  it("'save-failed' stays a noticeable standard error", () => {
    const { deps, gameCallbacks } = createCallbacksHarness();
    gameCallbacks.onEvent({ type: 'save-failed', message: 'quota' });
    const [toast] = deps.toasts.get().toasts;
    expect(toast?.variant).toBe('standard');
    expect(toast?.kind).toBe('error');
    expect(toast?.timeoutMs).toBe(TOAST_MS.error);
  });
});

describe('toast layout: corner, shrink-to-fit, never centred', () => {
  it('viewport anchors to the right edge below the HUD, not screen centre', () => {
    const viewport = cssRule('.toast-viewport');
    expect(viewport).toContain('right:');
    expect(viewport).not.toContain('left: 50%');
    expect(viewport).not.toContain('translateX(-50%)');
    expect(viewport).toContain('var(--hud-toast-top');
    expect(viewport).toContain('align-items: flex-end');
  });

  it('toasts shrink to their message with a capped max width', () => {
    expect(cssRule('.toast-viewport')).toContain('width: fit-content');
    expect(cssRule('.toast-viewport')).toContain('max-width: min(320px, calc(100dvw - 56px))');
    expect(cssRule('.toast')).toContain('width: fit-content');
  });

  it('quiet pill is smaller than a standard toast', () => {
    const quiet = cssRule('.toast--quiet');
    expect(quiet).toContain('border-radius: 999px');
    expect(quiet).toContain('font-size: 13px');
    expect(quiet).toContain('padding: 4px 10px');
  });
});
