import type { ActionHooks } from '../domain/contracts';

/**
 * The only imperative-DOM code in the application layer, isolated
 * behind adapters that return their own cleanup. React/Redact owns
 * the DOM; these exist because the shell renders plain HUD buttons /
 * joystick bases the imperative game must bind to. Flagged for
 * integration: presentation should own these bindings and pass
 * intents through GamePort instead.
 */

function hudButtonId(e: Event): string | null {
  const target = e.target;
  if (!(target instanceof Element)) return null;
  return target.closest('#btnJump,#btnDown,#btnBreak,#btnPlace')?.id ?? null;
}

export interface HudButtonHooks {
  readonly setJumpHeld: (held: boolean) => void;
  readonly setDownHeld: (held: boolean) => void;
  readonly unlockAudio: () => void;
}

/** Bind the shell's HUD buttons (jump/down/break/place) to actions. */
export function bindHudButtons(actions: ActionHooks, hooks: HudButtonHooks): () => void {
  const handlers: Record<string, { down: () => void; up: () => void }> = {
    btnJump: { down: () => hooks.setJumpHeld(true), up: () => hooks.setJumpHeld(false) },
    btnDown: { down: () => hooks.setDownHeld(true), up: () => hooks.setDownHeld(false) },
    btnBreak: { down: () => actions.setBreakHeld(true, 'hud'), up: () => actions.setBreakHeld(false, 'hud') },
    btnPlace: { down: () => actions.setPlaceHeld(true, 'hud'), up: () => actions.setPlaceHeld(false, 'hud') },
  };
  const active = new Map<number, string>();
  const onDown = (e: PointerEvent): void => {
    const id = hudButtonId(e);
    if (!id) return;
    e.preventDefault();
    hooks.unlockAudio();
    active.set(e.pointerId, id);
    handlers[id]?.down();
  };
  const onUp = (e: PointerEvent): void => {
    const id = active.get(e.pointerId) ?? hudButtonId(e);
    if (!id) return;
    active.delete(e.pointerId);
    handlers[id]?.up();
  };
  document.addEventListener('pointerdown', onDown);
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
  return () => {
    document.removeEventListener('pointerdown', onDown);
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  };
}

/** Shell-rendered joystick elements touch controls position. */
export function joystickElements(): { base: HTMLElement | null; knob: HTMLElement | null } {
  return { base: document.getElementById('joyBase'), knob: document.getElementById('joyKnob') };
}

export function bindResize(onResize: () => void): () => void {
  globalThis.addEventListener('resize', onResize);
  globalThis.addEventListener('orientationchange', onResize);
  return () => {
    globalThis.removeEventListener('resize', onResize);
    globalThis.removeEventListener('orientationchange', onResize);
  };
}

export function viewportSize(canvas: HTMLCanvasElement): { width: number; height: number } {
  return {
    width: canvas.clientWidth || globalThis.innerWidth,
    height: canvas.clientHeight || globalThis.innerHeight,
  };
}

/**
 * One-shot WebGL fallback after repeated WebGPU errors. The session
 * flag prevents a reload loop when WebGL also errors. Returns false
 * when the fallback was already used (caller stays put).
 */
export function claimWebglFallback(): boolean {
  try {
    if (sessionStorage.getItem('voxel-webgl-fallback') === '1') return false;
    sessionStorage.setItem('voxel-webgl-fallback', '1');
    return true;
  } catch {
    return false;
  }
}

export function reloadWithWebgl(): void {
  const url = new URL(location.href);
  url.searchParams.set('webgl', '');
  location.assign(url.toString());
}
