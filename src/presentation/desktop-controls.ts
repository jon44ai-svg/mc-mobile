import type { ActionHooks } from '../domain/contracts';
import type { InputState } from './input-state';

export interface DesktopControlsConfig {
  readonly breakRepeat: number;
  readonly lookSens: number;
}

/**
 * Desktop adapter: WASD/arrows + Space, pointer-lock mouse look,
 * LMB hold = break (repeat), RMB = place.
 *
 * Same InputState contract as TouchControls, so the game is agnostic about
 * which device is driving it (Liskov Substitution at the input boundary).
 */
export class DesktopControls {
  readonly #state: InputState;
  readonly #keys: Record<string, boolean> = Object.create(null) as Record<string, boolean>;
  #repeat: number | null = null;

  constructor(layer: HTMLElement, state: InputState, actions: ActionHooks, cfg: DesktopControlsConfig) {
    this.#state = state;

    layer.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== layer) {
        void layer.requestPointerLock();
        return;
      }
      if (e.button === 0) {
        actions.breakBlock();
        if (this.#repeat !== null) window.clearInterval(this.#repeat);
        this.#repeat = window.setInterval(actions.breakBlock, cfg.breakRepeat);
      } else if (e.button === 2) {
        actions.placeBlock();
      }
    });

    document.addEventListener('mouseup', () => {
      if (this.#repeat !== null) window.clearInterval(this.#repeat);
    });
    document.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === layer) {
        state.addLook(e.movementX * cfg.lookSens, e.movementY * cfg.lookSens);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') e.preventDefault();
      this.#keys[e.code] = true;
      this.#applyKeys();
    });
    document.addEventListener('keyup', (e) => {
      this.#keys[e.code] = false;
      this.#applyKeys();
    });
  }

  #applyKeys(): void {
    const k = this.#keys;
    this.#state.move.x =
      (k['KeyD'] ? 1 : 0) - (k['KeyA'] ? 1 : 0) + (k['ArrowRight'] ? 1 : 0) - (k['ArrowLeft'] ? 1 : 0);
    this.#state.move.z = (k['KeyW'] ? 1 : 0) - (k['KeyS'] ? 1 : 0) + (k['ArrowUp'] ? 1 : 0) - (k['ArrowDown'] ? 1 : 0);
    this.#state.jumpHeld = k['Space'] === true;
  }
}
