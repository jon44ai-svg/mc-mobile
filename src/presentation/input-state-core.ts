import type { LookDelta, MoveIntent, Vec2 } from '../domain/contracts';

// Per-source slices: an adapter writes only its own slice, so releasing
// one source can never zero another's held state. Move merge is
// dominant-source (tie: touch > desktop > hud), clamped to magnitude 1;
// booleans OR across sources; look deltas sum and consume once.
export type InputSourceId = 'touch' | 'desktop' | 'hud';

export interface SourceSlice {
  move: Vec2;
  jumpHeld: boolean;
  downHeld: boolean;
  sprintHeld: boolean;
}

const blankSlice = (): SourceSlice => ({
  move: { x: 0, z: 0 },
  jumpHeld: false,
  downHeld: false,
  sprintHeld: false,
});

function clearSlice(slice: SourceSlice): void {
  slice.move.x = 0;
  slice.move.z = 0;
  slice.jumpHeld = false;
  slice.downHeld = false;
  slice.sprintHeld = false;
}

const MOVE_PRIORITY: readonly InputSourceId[] = ['touch', 'desktop', 'hud'];

export interface InputStateApi extends MoveIntent {
  source(id: InputSourceId): SourceSlice;
  readonly look: LookDelta;
  addLook(dx: number, dy: number): void;
  consumeLook(): LookDelta;
  reset(source: InputSourceId | null): void;
  resetSource(source: InputSourceId): void;
  resetAll(): void;
}

export function createInputState(): InputStateApi {
  const slices: Record<InputSourceId, SourceSlice> = {
    touch: blankSlice(),
    desktop: blankSlice(),
    hud: blankSlice(),
  };
  const look: LookDelta = { dx: 0, dy: 0 };
  const held = (key: 'jumpHeld' | 'downHeld' | 'sprintHeld'): boolean =>
    slices.touch[key] || slices.desktop[key] || slices.hud[key];
  const resetAll = (): void => {
    for (const id of MOVE_PRIORITY) clearSlice(slices[id]);
    look.dx = 0;
    look.dy = 0;
  };
  return {
    source: (id) => slices[id],
    get move(): Vec2 {
      let best: Vec2 = { x: 0, z: 0 };
      let bestMag = 0;
      for (const id of MOVE_PRIORITY) {
        const m = slices[id].move;
        const mag = Math.hypot(m.x, m.z);
        if (mag > bestMag) {
          bestMag = mag;
          best = m;
        }
      }
      return bestMag <= 1 ? { x: best.x, z: best.z } : { x: best.x / bestMag, z: best.z / bestMag };
    },
    // Merged-field assignment writes the hud slice only (MoveIntent shape).
    set move(value: Vec2) {
      slices.hud.move.x = value.x;
      slices.hud.move.z = value.z;
    },
    get jumpHeld(): boolean {
      return held('jumpHeld');
    },
    set jumpHeld(value: boolean) {
      slices.hud.jumpHeld = value;
    },
    get downHeld(): boolean {
      return held('downHeld');
    },
    set downHeld(value: boolean) {
      slices.hud.downHeld = value;
    },
    get sprintHeld(): boolean {
      return held('sprintHeld');
    },
    set sprintHeld(value: boolean) {
      slices.hud.sprintHeld = value;
    },
    get look(): LookDelta {
      return { dx: look.dx, dy: look.dy };
    },
    addLook(dx, dy) {
      look.dx += dx;
      look.dy += dy;
    },
    consumeLook() {
      const consumed = { dx: look.dx, dy: look.dy };
      look.dx = 0;
      look.dy = 0;
      return consumed;
    },
    reset(source) {
      if (source === null) resetAll();
      else clearSlice(slices[source]);
    },
    resetSource: (source) => clearSlice(slices[source]),
    resetAll,
  };
}

