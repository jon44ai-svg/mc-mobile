/**
 * Architectural contracts (interfaces) for the domain layer.
 *
 * Every dependency in the domain layer is typed against one of these
 * structural contracts. Systems depend on these abstractions - never on
 * concrete implementations (Dependency Inversion). Substituting an
 * implementation that satisfies the shape is safe (Liskov Substitution),
 * which is what makes the engine testable with plain mocks and the renderer
 * backend swappable. TypeScript enforces the shapes at compile time.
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

/** Read side of a voxel world. */
export interface IBlockSource {
  inBounds(x: number, y: number, z: number): boolean;
  /** Block id, AIR outside bounds. */
  get(x: number, y: number, z: number): number;
}

/** Write side of a voxel world. */
export interface IBlockSink {
  set(x: number, y: number, z: number, id: number): void;
}

/** Voxel-space dimensions a generator needs to fill a world. */
export interface IWorldDimensions {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

/**
 * Collision oracle for the player body. Injection point that keeps physics
 * independent of world storage (and makes it trivially testable).
 */
export type ISolidityProbe = (x: number, y: number, z: number) => boolean;

/** Movement intent produced by any input controller. */
export interface MoveIntent {
  /** x: strafe right, z: forward. */
  move: Vec2;
  jumpHeld: boolean;
}

/** Look delta accumulated since last consumption. */
export interface LookDelta {
  /** Yaw input (radians). */
  dx: number;
  /** Pitch input (radians). */
  dy: number;
}

/**
 * Gameplay actions a HUD/controls adapter may trigger.
 * Segregated: input adapters only see the actions they actually use.
 */
export interface ActionHooks {
  breakBlock(): void;
  placeBlock(): void;
}

/** Anything that can produce a world (terrain, flat plot, imported map). */
export interface IWorldGenerator {
  generate(world: IBlockSink & IWorldDimensions): void;
}
