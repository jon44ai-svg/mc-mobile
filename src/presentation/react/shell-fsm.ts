/**
 * Single source of truth for shell UI state.
 *
 * Before this module the implicit machine was duplicated across five
 * owners: session.phase (stores), GameScreen overlay/loading/quitArmed
 * useState, hud.dead, hud.paused and hud.panel. Each writer guessed the
 * others' state, so e.g. closing an overlay during load, dying behind a
 * panel, or pausing during load each needed ad-hoc reconciliation.
 *
 * Now: one discriminated state, one pure transition function, illegal
 * events are no-ops returning the identical reference. Game-side state
 * (hud.dead / hud.panel) enters only as events (HUD_DEAD, PANEL_*); the
 * game FSM itself is owned by the application stream — this interface
 * stays compatible with the existing GameCallbacks/GamePort surface.
 * Session `phase` is derived from this state, never written directly.
 */

export type Overlay = 'none' | 'pause' | 'inventory' | 'settings' | 'help';
export type OpenOverlay = Exclude<Overlay, 'none'>;
export type SessionPhase = 'title' | 'loading' | 'playing' | 'paused' | 'dead' | 'error';

export type ShellUiState =
  | { readonly kind: 'title' }
  | { readonly kind: 'loading'; readonly worldId: string; readonly overlay: Overlay }
  | { readonly kind: 'playing'; readonly worldId: string; readonly panelOpen: boolean }
  | {
      readonly kind: 'paused';
      readonly worldId: string;
      readonly overlay: OpenOverlay;
      readonly quitArmed: boolean;
    }
  | { readonly kind: 'dead'; readonly worldId: string; readonly quitArmed: boolean }
  | { readonly kind: 'error'; readonly worldId: string | null; readonly message: string };

export type ShellEvent =
  | { readonly type: 'LOAD_START'; readonly worldId: string }
  | { readonly type: 'LOAD_READY'; readonly dead: boolean; readonly panelOpen: boolean }
  | { readonly type: 'LOAD_FAILED'; readonly message: string }
  | { readonly type: 'OPEN_OVERLAY'; readonly overlay: OpenOverlay }
  | { readonly type: 'CLOSE_OVERLAY' }
  | { readonly type: 'PAUSE_REQUEST' }
  | { readonly type: 'HUD_DEAD' }
  | { readonly type: 'HUD_ALIVE'; readonly panelOpen: boolean }
  | { readonly type: 'PANEL_OPEN' }
  | { readonly type: 'PANEL_CLOSE' }
  | { readonly type: 'QUIT_ARM' }
  | { readonly type: 'QUIT_DISARM' }
  | { readonly type: 'FATAL'; readonly message: string }
  | { readonly type: 'FATAL_DISMISSED' }
  | { readonly type: 'LEAVE' };

export const initialShellUi: ShellUiState = { kind: 'title' };

export function transitionShell(state: ShellUiState, event: ShellEvent): ShellUiState {
  switch (event.type) {
    case 'LOAD_START':
      return { kind: 'loading', worldId: event.worldId, overlay: 'none' };
    case 'LOAD_READY': {
      if (state.kind !== 'loading') return state;
      if (event.dead) return { kind: 'dead', worldId: state.worldId, quitArmed: false };
      if (state.overlay !== 'none') {
        return { kind: 'paused', worldId: state.worldId, overlay: state.overlay, quitArmed: false };
      }
      return { kind: 'playing', worldId: state.worldId, panelOpen: event.panelOpen };
    }
    case 'LOAD_FAILED':
      return state.kind === 'loading'
        ? { kind: 'error', worldId: state.worldId, message: event.message }
        : state;
    case 'OPEN_OVERLAY':
      if (state.kind === 'loading') return { ...state, overlay: event.overlay };
      if (state.kind === 'playing' || state.kind === 'paused') {
        return { kind: 'paused', worldId: state.worldId, overlay: event.overlay, quitArmed: false };
      }
      return state;
    case 'CLOSE_OVERLAY':
      if (state.kind === 'loading') return { ...state, overlay: 'none' };
      if (state.kind === 'paused') return { kind: 'playing', worldId: state.worldId, panelOpen: false };
      return state;
    case 'PAUSE_REQUEST':
      if (state.kind === 'playing') {
        return { kind: 'paused', worldId: state.worldId, overlay: 'pause', quitArmed: false };
      }
      if (state.kind === 'loading' && state.overlay === 'none') return { ...state, overlay: 'pause' };
      return state;
    case 'HUD_DEAD':
      // Death wins over panel/overlay, but never interrupts loading:
      // LOAD_READY carries the restored dead flag instead.
      if (state.kind === 'playing' || state.kind === 'paused') {
        return { kind: 'dead', worldId: state.worldId, quitArmed: false };
      }
      return state;
    case 'HUD_ALIVE':
      return state.kind === 'dead'
        ? { kind: 'playing', worldId: state.worldId, panelOpen: event.panelOpen }
        : state;
    case 'PANEL_OPEN':
      return state.kind === 'playing' && !state.panelOpen ? { ...state, panelOpen: true } : state;
    case 'PANEL_CLOSE':
      return state.kind === 'playing' && state.panelOpen ? { ...state, panelOpen: false } : state;
    case 'QUIT_ARM':
      if ((state.kind === 'paused' || state.kind === 'dead') && !state.quitArmed) {
        return { ...state, quitArmed: true };
      }
      return state;
    case 'QUIT_DISARM':
      if ((state.kind === 'paused' || state.kind === 'dead') && state.quitArmed) {
        return { ...state, quitArmed: false };
      }
      return state;
    case 'FATAL':
      return {
        kind: 'error',
        worldId: state.kind === 'title' ? null : state.worldId,
        message: event.message,
      };
    case 'FATAL_DISMISSED':
      return state.kind === 'error' ? { kind: 'title' } : state;
    case 'LEAVE':
      return state.kind === 'title' ? state : { kind: 'title' };
  }
}

// -------------------------------------------------------------- selectors

export function phaseOf(state: ShellUiState): SessionPhase {
  return state.kind;
}

export function overlayOf(state: ShellUiState): Overlay {
  if (state.kind === 'loading' || state.kind === 'paused') return state.overlay;
  return 'none';
}

export function quitArmedOf(state: ShellUiState): boolean {
  return (state.kind === 'paused' || state.kind === 'dead') && state.quitArmed;
}

export function panelVisible(state: ShellUiState): boolean {
  return state.kind === 'playing' && state.panelOpen;
}

/**
 * Save-overwrite guard: the shell may only ask the game to persist once
 * loading finished. During loading the in-memory world may be a fresh /
 * partially-restored one; saving then could overwrite the real save
 * (pause/dispose/visibility during load must not enable that path).
 */
export function canSave(state: ShellUiState): boolean {
  return state.kind === 'playing' || state.kind === 'paused' || state.kind === 'dead';
}
