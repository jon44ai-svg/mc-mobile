import type { LookDelta, MoveIntent, Vec2 } from '../domain/contracts';

/**
 * Per-source input state (plan 06 §2 / B09).
 *
 * Each adapter owns exactly one source slice and writes only that slice:
 *  - 'touch'   — TouchControls (joystick move + sprint-at-full-tilt)
 *  - 'desktop' — DesktopControls (WASD/arrows, Space, Shift/Ctrl)
 *  - 'hud'     — React shell buttons (jump/down/sprint, optional move)
 *
 * The merged getters are what the game reads each frame. Because slices are
 * independent, releasing one source (joystick finger up, Space keyup, HUD
 * button release) can never zero another source's held state — the root
 * cause of the old stuck/cancelled-input bugs.
 *
 * Merge rules:
 *  - move: dominant source wins (largest magnitude; tie-break
 *    touch > desktop > hud), magnitude clamped to <= 1. Summing would skew
 *    direction and double-count (W + ArrowUp used to yield z = 2).
 *  - jumpHeld / downHeld / sprintHeld: OR across sources.
 *  - look: summed deltas, consumed once per frame via consumeLook().
 */
export type InputSourceId = 'touch' | 'desktop' | 'hud';

/** Held (level-triggered) state owned by exactly one adapter. */
export interface SourceSlice {
  move: Vec2;
  jumpHeld: boolean;
  downHeld: boolean;
  sprintHeld: boolean;
}

function blankSlice(): SourceSlice {
  return { move: { x: 0, z: 0 }, jumpHeld: false, downHeld: false, sprintHeld: false };
}

function clearSlice(slice: SourceSlice): void {
  slice.move.x = 0;
  slice.move.z = 0;
  slice.jumpHeld = false;
  slice.downHeld = false;
  slice.sprintHeld = false;
}

/** Tie-break priority for dominant-move selection, highest first. */
const MOVE_PRIORITY: readonly InputSourceId[] = ['touch', 'desktop', 'hud'];

export class InputState implements MoveIntent {
  readonly #slices: Record<InputSourceId, SourceSlice> = {
    touch: blankSlice(),
    desktop: blankSlice(),
    hud: blankSlice(),
  };
  readonly #look: LookDelta = { dx: 0, dy: 0 };

  /**
   * The slice owned by `id`. Adapters keep the returned reference and mutate
   * it; they must never write another source's slice.
   */
  source(id: InputSourceId): SourceSlice {
    return this.#slices[id];
  }

  /** Merged move intent: dominant source, magnitude clamped to <= 1. Fresh object per read. */
  get move(): Vec2 {
    let best: Vec2 = { x: 0, z: 0 };
    let bestMag = 0;
    for (const id of MOVE_PRIORITY) {
      const m = this.#slices[id].move;
      const mag = Math.hypot(m.x, m.z);
      if (mag > bestMag) {
        bestMag = mag;
        best = m;
      }
    }
    if (bestMag <= 1) return { x: best.x, z: best.z };
    return { x: best.x / bestMag, z: best.z / bestMag };
  }

  /**
   * Legacy write shim: assigning merged fields writes the 'hud' slice, so the
   * old DOM HUD (`inputState.jumpHeld = true`) keeps working until the React
   * shell replaces it. New code should write `source('hud')` directly.
   */
  set move(value: Vec2) {
    this.#slices.hud.move.x = value.x;
    this.#slices.hud.move.z = value.z;
  }

  get jumpHeld(): boolean {
    return this.#slices.touch.jumpHeld || this.#slices.desktop.jumpHeld || this.#slices.hud.jumpHeld;
  }

  set jumpHeld(value: boolean) {
    this.#slices.hud.jumpHeld = value;
  }

  get downHeld(): boolean {
    return this.#slices.touch.downHeld || this.#slices.desktop.downHeld || this.#slices.hud.downHeld;
  }

  set downHeld(value: boolean) {
    this.#slices.hud.downHeld = value;
  }

  get sprintHeld(): boolean {
    return this.#slices.touch.sprintHeld || this.#slices.desktop.sprintHeld || this.#slices.hud.sprintHeld;
  }

  set sprintHeld(value: boolean) {
    this.#slices.hud.sprintHeld = value;
  }

  /** Snapshot of accumulated look deltas (copy; use consumeLook() per frame). */
  get look(): LookDelta {
    return { dx: this.#look.dx, dy: this.#look.dy };
  }

  addLook(dx: number, dy: number): void {
    this.#look.dx += dx;
    this.#look.dy += dy;
  }

  /** Accumulated look since last call; resets the accumulator. */
  consumeLook(): LookDelta {
    const l: LookDelta = { dx: this.#look.dx, dy: this.#look.dy };
    this.#look.dx = 0;
    this.#look.dy = 0;
    return l;
  }

  /**
   * Clear one source slice, or — with no argument — every slice plus the
   * look accumulator. Idempotent; safe to call from blur/visibility/pause.
   */
  reset(source?: InputSourceId): void {
    if (source !== undefined) {
      clearSlice(this.#slices[source]);
      return;
    }
    this.resetAll();
  }

  /** Alias for reset(source), matching the plan's naming. */
  resetSource(source: InputSourceId): void {
    clearSlice(this.#slices[source]);
  }

  /** Clear all slices and pending look deltas. */
  resetAll(): void {
    clearSlice(this.#slices.touch);
    clearSlice(this.#slices.desktop);
    clearSlice(this.#slices.hud);
    this.#look.dx = 0;
    this.#look.dy = 0;
  }
}
