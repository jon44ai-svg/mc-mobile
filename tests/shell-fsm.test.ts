import { describe, expect, it } from 'vitest';

import { GenerationGuard, runGuarded } from '../src/presentation/react/async-guard';
import { adaptGamePort, callOptional } from '../src/presentation/react/game-port';
import { capabilitiesForMode } from '../src/presentation/react/mode-capabilities';
import {
  canSave,
  initialShellUi,
  overlayOf,
  panelVisible,
  phaseOf,
  quitArmedOf,
  transitionShell,
  type ShellUiState,
} from '../src/presentation/react/shell-fsm';
import { createSessionStore, dispatchShell } from '../src/presentation/react/stores';

const loading: ShellUiState = { kind: 'loading', worldId: 'w1', overlay: 'none' };
const playing: ShellUiState = { kind: 'playing', worldId: 'w1', panelOpen: false };

describe('shell FSM', () => {
  it('load -> ready -> pause overlay -> close -> playing', () => {
    let s = transitionShell(initialShellUi, { type: 'LOAD_START', worldId: 'w1' });
    expect(phaseOf(s)).toBe('loading');
    s = transitionShell(s, { type: 'LOAD_READY', dead: false, panelOpen: false });
    expect(s).toEqual(playing);
    s = transitionShell(s, { type: 'OPEN_OVERLAY', overlay: 'inventory' });
    expect(overlayOf(s)).toBe('inventory');
    s = transitionShell(s, { type: 'CLOSE_OVERLAY' });
    expect(s).toEqual(playing);
  });

  it('overlay opened during load survives LOAD_READY as paused', () => {
    const s = transitionShell(transitionShell(loading, { type: 'PAUSE_REQUEST' }), {
      type: 'LOAD_READY',
      dead: false,
      panelOpen: true,
    });
    expect(s).toEqual({ kind: 'paused', worldId: 'w1', overlay: 'pause', quitArmed: false });
  });

  it('restored death wins over overlay; respawn returns to playing', () => {
    const dead = transitionShell(loading, { type: 'LOAD_READY', dead: true, panelOpen: false });
    expect(dead.kind).toBe('dead');
    expect(transitionShell(dead, { type: 'OPEN_OVERLAY', overlay: 'pause' })).toBe(dead);
    expect(transitionShell(dead, { type: 'HUD_ALIVE', panelOpen: false })).toEqual(playing);
  });

  it('death closes panel/overlay; panel only visible while playing', () => {
    const withPanel = transitionShell(playing, { type: 'PANEL_OPEN' });
    expect(panelVisible(withPanel)).toBe(true);
    const dead = transitionShell(withPanel, { type: 'HUD_DEAD' });
    expect(panelVisible(dead)).toBe(false);
    expect(transitionShell(loading, { type: 'HUD_DEAD' })).toBe(loading);
  });

  it('illegal events are identity no-ops', () => {
    expect(transitionShell(initialShellUi, { type: 'CLOSE_OVERLAY' })).toBe(initialShellUi);
    expect(transitionShell(playing, { type: 'LOAD_READY', dead: false, panelOpen: false })).toBe(playing);
    expect(transitionShell(playing, { type: 'QUIT_ARM' })).toBe(playing);
  });

  it('quit arm only in paused/dead and resets on overlay change', () => {
    const paused = transitionShell(playing, { type: 'OPEN_OVERLAY', overlay: 'pause' });
    const armed = transitionShell(paused, { type: 'QUIT_ARM' });
    expect(quitArmedOf(armed)).toBe(true);
    expect(quitArmedOf(transitionShell(armed, { type: 'OPEN_OVERLAY', overlay: 'settings' }))).toBe(false);
  });

  it('canSave is false during load/title/error (save-overwrite guard)', () => {
    expect(canSave(loading)).toBe(false);
    expect(canSave(initialShellUi)).toBe(false);
    expect(canSave({ kind: 'error', worldId: 'w1', message: 'x' })).toBe(false);
    expect(canSave(playing)).toBe(true);
    expect(canSave({ kind: 'dead', worldId: 'w1', quitArmed: false })).toBe(true);
  });

  it('session store mirrors are derived by dispatchShell only', () => {
    const store = createSessionStore();
    dispatchShell(store, { type: 'LOAD_START', worldId: 'w9' });
    expect(store.state.phase).toBe('loading');
    expect(store.state.currentWorldId).toBe('w9');
    dispatchShell(store, { type: 'FATAL', message: 'boom' });
    expect(store.state).toMatchObject({ phase: 'error', fatal: 'boom' });
    dispatchShell(store, { type: 'FATAL_DISMISSED' });
    expect(store.state).toMatchObject({ phase: 'title', fatal: null, currentWorldId: null });
  });
});

describe('generation guard', () => {
  it('begin invalidates earlier tokens; invalidate kills all', () => {
    const guard = new GenerationGuard();
    const first = guard.begin();
    const second = guard.begin();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
    guard.invalidate();
    expect(guard.isCurrent(second)).toBe(false);
  });

  it('runGuarded reports errors only while current', async () => {
    const guard = new GenerationGuard();
    const errors: unknown[] = [];
    await runGuarded(
      guard,
      () => Promise.reject(new Error('x')),
      (e) => errors.push(e),
    );
    expect(errors).toHaveLength(1);
    const stale = runGuarded(
      guard,
      async () => {
        guard.invalidate();
        throw new Error('stale');
      },
      (e) => errors.push(e),
    );
    await stale;
    expect(errors).toHaveLength(1);
  });
});

describe('adapted game port + capabilities', () => {
  it('absent game is a null-object with explicit-null optional methods', async () => {
    const port = adaptGamePort(null);
    expect(port.present).toBe(false);
    expect(port.closePanel).toBeNull();
    expect(port.moveInventory(0, 1, null)).toBe(false);
    expect(await port.saveNow()).toBe(true);
    const toasts: string[] = [];
    expect(callOptional((m) => toasts.push(m), 'refused', port.craftFromGrid)).toBe(false);
    expect(toasts).toEqual(['Not available yet']);
  });

  it('capabilities differ by mode in one place', () => {
    expect(capabilitiesForMode('creative')).toMatchObject({ creativePalette: true, canCraft: false });
    expect(capabilitiesForMode('survival')).toMatchObject({ showVitals: true, canCraft: true });
  });
});
