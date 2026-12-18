import type { ActionHooks } from '../domain/contracts';
import type { GameControlElements } from './ports';

/**
 * The only imperative-DOM code in this layer, behind cleanup-returning
 * adapters. Elements arrive as typed refs from the shell; no DOM ids.
 */

export interface HudButtonHooks {
  readonly setJumpHeld: (held: boolean) => void;
  readonly setDownHeld: (held: boolean) => void;
  readonly unlockAudio: () => void;
}

/**
 * Bind the shell's HUD buttons (jump/down/break/place) to actions via
 * the typed element refs the shell hands over. Pointer capture is
 * tracked by pointerId so sliding off a button still releases it.
 */
export function bindHudButtons(controls: GameControlElements, actions: ActionHooks, hooks: HudButtonHooks): () => void {
  const bindings: readonly {
    readonly element: HTMLElement | null;
    readonly down: () => void;
    readonly up: () => void;
  }[] = [
    { element: controls.jump, down: () => hooks.setJumpHeld(true), up: () => hooks.setJumpHeld(false) },
    { element: controls.down, down: () => hooks.setDownHeld(true), up: () => hooks.setDownHeld(false) },
    {
      element: controls.break,
      down: () => actions.setBreakHeld(true, 'hud'),
      up: () => actions.setBreakHeld(false, 'hud'),
    },
    {
      element: controls.place,
      down: () => actions.setPlaceHeld(true, 'hud'),
      up: () => actions.setPlaceHeld(false, 'hud'),
    },
  ];
  const active = new Map<number, () => void>();
  const disposers: (() => void)[] = [];
  for (const binding of bindings) {
    const element = binding.element;
    if (element === null) continue;
    const onDown = (e: PointerEvent): void => {
      e.preventDefault();
      hooks.unlockAudio();
      active.set(e.pointerId, binding.up);
      binding.down();
    };
    element.addEventListener('pointerdown', onDown);
    disposers.push(() => element.removeEventListener('pointerdown', onDown));
  }
  const onUp = (e: PointerEvent): void => {
    const up = active.get(e.pointerId);
    if (up === undefined) return;
    active.delete(e.pointerId);
    up();
  };
  document.addEventListener('pointerup', onUp);
  document.addEventListener('pointercancel', onUp);
  return () => {
    for (const dispose of disposers) dispose();
    document.removeEventListener('pointerup', onUp);
    document.removeEventListener('pointercancel', onUp);
  };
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
