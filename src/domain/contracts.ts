/**
 * Architectural contracts (ports) for the domain layer.
 * Systems depend on these abstractions, never concrete implementations
 * (Dependency Inversion). Generic/reversible seams are deliberate: renderer,
 * mesher kernel, audio, storage, input and worldgen can be swapped without
 * touching domain/game logic.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface IBlockSource {
  inBounds(x: number, y: number, z: number): boolean;
  get(x: number, y: number, z: number): number;
}

export interface IBlockSink {
  set(x: number, y: number, z: number, id: number): void;
}

export interface IWorldDimensions {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

export type ISolidityProbe = (x: number, y: number, z: number) => boolean;
export type ILiquidProbe = (x: number, y: number, z: number) => boolean;

/** Movement intent produced by any input controller (per-source merged). */
export interface MoveIntent {
  move: Vec2;
  jumpHeld: boolean;
  downHeld: boolean;
  sprintHeld: boolean;
}

export interface LookDelta {
  dx: number;
  dy: number;
}

/** Held/released action intent; discrete taps are derived by the game. */
export type ActionSourceId = 'touch' | 'desktop' | 'hud';

export interface ActionHooks {
  breakBlock(): void;
  placeBlock(): void;
  /** Per-source held state: releasing one source never cancels another. */
  setBreakHeld(held: boolean, source?: ActionSourceId): void;
  setPlaceHeld(held: boolean, source?: ActionSourceId): void;
  selectSlot(index: number): void;
  cycleSlot(delta: number): void;
  attack(): void;
}

export interface IWorldGenerator {
  generate(world: IBlockSink & IWorldDimensions): void;
}

/** One voxel mutation, with enough payload for meshing/audio/autosave. */
export interface BlockChange {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly prev: number;
  readonly next: number;
}

export type GameMode = 'creative' | 'survival';

/** Why a placement attempt was rejected (shell turns this into feedback). */
export type PlaceBlockedReason =
  | 'no-item'
  | 'not-placeable'
  | 'out-of-stock'
  | 'no-target'
  | 'out-of-bounds'
  | 'blocked'
  | 'too-close';

/** Typed gameplay events: the single seam for audio/particles/objectives. */
export type GameEvent =
  | {
      readonly type: 'block-broken';
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly blockId: number;
    }
  | {
      readonly type: 'block-placed';
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly blockId: number;
    }
  | { readonly type: 'block-crack'; readonly progress: number }
  | {
      readonly type: 'place-blocked';
      readonly reason: PlaceBlockedReason;
      readonly itemId: string | null;
    }
  | { readonly type: 'item-gained'; readonly itemId: string; readonly count: number }
  | { readonly type: 'crafted'; readonly itemId: string; readonly count: number }
  | { readonly type: 'landed'; readonly impact: number }
  | { readonly type: 'jumped' }
  | { readonly type: 'step'; readonly blockId: number }
  | { readonly type: 'hurt'; readonly amount: number; readonly cause: string }
  | { readonly type: 'died'; readonly cause: string }
  | { readonly type: 'respawned' }
  | { readonly type: 'mob-spawned'; readonly kind: string }
  | { readonly type: 'mob-died'; readonly kind: string }
  | { readonly type: 'mob-sound'; readonly kind: string }
  | { readonly type: 'day-phase'; readonly phase: 'dawn' | 'day' | 'dusk' | 'night' }
  | { readonly type: 'objective'; readonly id: string; readonly text: string }
  | { readonly type: 'ui-click' }
  | { readonly type: 'saved' }
  | { readonly type: 'save-failed'; readonly message: string };

export interface IEventSink {
  emit(event: GameEvent): void;
}

/** Persistence port: IndexedDB/localStorage/memory adapters implement this. */
export interface IWorldStore {
  load(id: string): Promise<string | null>;
  save(id: string, data: string): Promise<void>;
  remove(id: string): Promise<void>;
  list(): Promise<readonly string[]>;
}

/** Audio port: procedural WebAudio adapter; null adapter for tests/mute. */
export interface IAudioPort {
  unlock(): void;
  setVolumes(sfx: number, music: number, muted: boolean): void;
  play(event: GameEvent): void;
  setAmbience(dayFraction: number, underwater: boolean): void;
  dispose(): void;
}
