import { WORLD_HEIGHT } from '../config/config';
import { bodyCollides, bodyOverlapsBlock, moveBodyAxis, type Axis, type BodyDimensions } from './aabb';
import type { ISolidityProbe, Vec2, Vec3 } from './contracts';
import type { MoveOptions, PlayerConfig } from './player-config';
import { updatePlayer } from './player-update';
import { advanceStepEye, createStepEyeState, type StepEyeState } from './step-smoothing';
import { createSwimState, type SwimState } from './swim';

export { CLIMB_SPEED, climbVelocity, type ClimbIntent } from './climb';
export type { MoveOptions, PlayerConfig } from './player-config';

const DEFAULT_STEP_EYE_SMOOTH_SECONDS = 0.12;
const DEFAULT_STEP_DOWN_MAX_DESCENT_BLOCKS_PER_SECOND = 3.6;
const MAX_FRAME_SECONDS = 0.05;
const MOVE_INPUT_EPSILON = 0.01;

function validateConfig(config: PlayerConfig): PlayerConfig {
  for (const [name, value] of Object.entries(config)) {
    if (value !== undefined && !Number.isFinite(value)) throw new RangeError(`PlayerConfig.${name} must be finite`);
  }
  if (config.width <= 0 || config.height <= 0) throw new RangeError('PlayerConfig width/height must be positive');
  return Object.freeze({ ...config });
}

/**
 * First-person body. Public pos/vel/yaw/pitch are the application
 * layer's mutation seam (spawn/teleport/look); physics itself is
 * pure functions over this state (aabb.ts). Solidity is injected.
 */
export class Player {
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yawRadians = 0;
  pitchRadians = -0.2;
  onGround = false;
  lastLandingImpact = 0;
  distanceTravelled = 0;
  /** Swimming/air state; updated every update() (domain/swim.ts). */
  readonly swim: SwimState = createSwimState();

  readonly #config: PlayerConfig;
  readonly #isSolid: ISolidityProbe;
  readonly #dimensions: BodyDimensions;
  readonly #stepEye: StepEyeState = createStepEyeState();
  #pendingStepRiseBlocks = 0;

  constructor(config: PlayerConfig, isSolid: ISolidityProbe) {
    this.#config = validateConfig(config);
    this.#isSolid = isSolid;
    this.#dimensions = { widthBlocks: config.width, heightBlocks: config.height };
  }

  get yaw(): number {
    return this.yawRadians;
  }
  set yaw(value: number) {
    this.yawRadians = value;
  }
  get pitch(): number {
    return this.pitchRadians;
  }
  set pitch(value: number) {
    this.pitchRadians = value;
  }

  collides(px: number, py: number, pz: number): boolean {
    return bodyCollides(this.#dimensions, this.#isSolid, px, py, pz);
  }
  overlapsBlock(bx: number, by: number, bz: number): boolean {
    return bodyOverlapsBlock(this.#dimensions, this.pos, bx, by, bz);
  }
  get embedded(): boolean {
    return this.collides(this.pos.x, this.pos.y, this.pos.z);
  }

  /** Nudge upward until free (bounded); returns success. */
  depenetrate(maxRiseBlocks = 4): boolean {
    if (!this.embedded) return true;
    const startY = this.pos.y;
    for (let rise = 0.1; rise <= maxRiseBlocks; rise += 0.1) {
      if (!this.collides(this.pos.x, startY + rise, this.pos.z)) {
        this.pos.y = startY + rise;
        this.vel.y = 0;
        return true;
      }
    }
    return false;
  }

  moveAxis(axis: Axis, deltaBlocks: number): boolean {
    return moveBodyAxis(
      this,
      this.#dimensions,
      this.#isSolid,
      axis,
      deltaBlocks,
      this.#config.stepHeight ?? 0,
      (rise) => {
        this.#pendingStepRiseBlocks += rise;
      },
    );
  }

  update(dtSeconds: number, move: Vec2, jumpHeld: boolean, options: MoveOptions = {}): void {
    // Embedded rescue: axis snapping assumes a free start, so a player
    // who ends up inside solid terrain (falling block, obstructed
    // teleport, terrain streaming in around them) can never move out
    // unaided. Push up to the first free position, up to the world
    // top; normal play is never embedded, so this is inert then.
    if (this.embedded) this.depenetrate(WORLD_HEIGHT);
    const startFeetY = this.pos.y;
    this.#pendingStepRiseBlocks = 0;
    updatePlayer(this, this.#config, (axis, delta) => this.moveAxis(axis, delta), dtSeconds, move, jumpHeld, options);
    const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(dtSeconds, MAX_FRAME_SECONDS)) : 0;
    advanceStepEye(
      this.#stepEye,
      {
        dtSeconds: dt,
        autoStepRiseBlocks: this.#pendingStepRiseBlocks,
        feetY: this.pos.y,
        feetDeltaYBlocks: this.pos.y - startFeetY,
        onGround: this.onGround,
        verticalVelocityBlocksPerSecond: this.vel.y,
        wantsHorizontalMove: Math.hypot(move.x, move.z) > MOVE_INPUT_EPSILON,
        freeMovement: (options.fly ?? false) || (options.inLiquid ?? false) || (options.climbing ?? false),
      },
      {
        smoothSeconds: this.#config.stepEyeSmoothSeconds ?? DEFAULT_STEP_EYE_SMOOTH_SECONDS,
        stepDownMaxDescentBlocksPerSecond:
          this.#config.stepDownMaxDescentBlocksPerSecond ?? DEFAULT_STEP_DOWN_MAX_DESCENT_BLOCKS_PER_SECOND,
        maxStepBlocks: this.#config.stepHeight ?? 0,
      },
    );
  }

  /** Eye position including the auto-step smoothing offset. */
  get eyePosition(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.#config.eye + this.#stepEye.offsetBlocks, z: this.pos.z };
  }
}
