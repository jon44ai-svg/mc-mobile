import type { ActionHooks } from '../domain/contracts';
import type { InputState } from './input-state';

export interface TouchControlsConfig {
  readonly breakDelay: number;
  readonly breakRepeat: number;
  readonly tapTime: number;
  readonly tapMove: number;
  readonly lookSens: number;
}

interface LookEntry {
  lastX: number;
  lastY: number;
  readonly startX: number;
  readonly startY: number;
  readonly startT: number;
  moved: boolean;
  longFired: boolean;
  timer: number | null;
  repeat: number | null;
}

/**
 * Touch adapter: left half of the screen is a floating joystick, right half is
 * look-drag. A short tap places a block; a hold breaks (with repeat).
 *
 * Single Responsibility: translate raw touch events into InputState + action
 * calls. It knows nothing about the player, the world or rendering.
 */
export class TouchControls {
  readonly #state: InputState;
  readonly #actions: ActionHooks;
  readonly #cfg: TouchControlsConfig;
  #joyId: number | null = null;
  #joyCX = 0;
  #joyCY = 0;
  readonly #looking = new Map<number, LookEntry>();
  readonly #base: HTMLElement | null;
  readonly #knob: HTMLElement | null;
  readonly #radius = 52;

  constructor(layer: HTMLElement, state: InputState, actions: ActionHooks, cfg: TouchControlsConfig) {
    this.#state = state;
    this.#actions = actions;
    this.#cfg = cfg;

    this.#base = document.getElementById('joyBase');
    this.#knob = document.getElementById('joyKnob');

    layer.addEventListener('touchstart', this.#onStart, { passive: false });
    layer.addEventListener('touchmove', this.#onMove, { passive: false });
    layer.addEventListener('touchend', this.#onEnd, { passive: false });
    layer.addEventListener('touchcancel', this.#onEnd, { passive: false });
  }

  #onStart = (e: TouchEvent): void => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.45 && this.#joyId === null) {
        this.#joyId = t.identifier;
        this.#joyCX = t.clientX;
        this.#joyCY = t.clientY;
        if (this.#base) {
          this.#base.style.display = 'block';
          this.#base.style.left = `${this.#joyCX - 64}px`;
          this.#base.style.top = `${this.#joyCY - 64}px`;
        }
        if (this.#knob) this.#knob.style.transform = 'translate(0,0)';
      } else {
        const entry: LookEntry = {
          lastX: t.clientX,
          lastY: t.clientY,
          startX: t.clientX,
          startY: t.clientY,
          startT: performance.now(),
          moved: false,
          longFired: false,
          timer: null,
          repeat: null,
        };
        entry.timer = window.setTimeout(() => {
          if (!entry.moved) {
            this.#actions.breakBlock();
            entry.longFired = true;
            entry.repeat = window.setInterval(() => this.#actions.breakBlock(), this.#cfg.breakRepeat);
          }
        }, this.#cfg.breakDelay);
        this.#looking.set(t.identifier, entry);
      }
    }
  };

  #onMove = (e: TouchEvent): void => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === this.#joyId) {
        let dx = t.clientX - this.#joyCX;
        let dy = t.clientY - this.#joyCY;
        const d = Math.hypot(dx, dy);
        if (d > this.#radius) {
          dx *= this.#radius / d;
          dy *= this.#radius / d;
        }
        if (this.#knob) this.#knob.style.transform = `translate(${dx}px,${dy}px)`;
        this.#state.move.x = dx / this.#radius;
        this.#state.move.z = -dy / this.#radius; // knob up = walk forward
      } else {
        const entry = this.#looking.get(t.identifier);
        if (!entry) continue;
        this.#state.addLook(
          (t.clientX - entry.lastX) * this.#cfg.lookSens,
          (t.clientY - entry.lastY) * this.#cfg.lookSens,
        );
        entry.lastX = t.clientX;
        entry.lastY = t.clientY;
        if (Math.hypot(t.clientX - entry.startX, t.clientY - entry.startY) > this.#cfg.tapMove) {
          entry.moved = true;
        }
      }
    }
  };

  #onEnd = (e: TouchEvent): void => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === this.#joyId) {
        this.#joyId = null;
        if (this.#base) this.#base.style.display = 'none';
        this.#state.move.x = 0;
        this.#state.move.z = 0;
      } else {
        const entry = this.#looking.get(t.identifier);
        if (!entry) continue;
        if (entry.timer !== null) window.clearTimeout(entry.timer);
        if (entry.repeat !== null) window.clearInterval(entry.repeat);
        const quickTap = !entry.moved && !entry.longFired && performance.now() - entry.startT < this.#cfg.tapTime;
        if (quickTap) this.#actions.placeBlock();
        this.#looking.delete(t.identifier);
      }
    }
  };
}
