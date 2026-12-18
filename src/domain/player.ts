import { WORLD_HEIGHT } from '../config/config';
import { bodyCollides, bodyOverlapsBlock, moveBodyAxis, type Axis, type BodyDimensions } from './aabb';
import type { ISolidityProbe, Vec2, Vec3 } from './contracts';
import { updatePlayer } from './player-update';
import { createSwimState, type SwimState } from './swim';

export { CLIMB_SPEED, climbVelocity, type ClimbIntent } from './climb';

export interface PlayerConfig {
  readonly width: number;
  readonly height: number;
  readonly eye: number;
  readonly speed: number;
  readonly jump: number;
  readonly gravity: number;
  readonly sprintMultiplier?: number;
  readonly flySpeed?: number;
  readonly swimSpeed?: number;
  readonly terminalVelocity?: number;
  readonly stepHeight?: number;
  readonly climbSpeed?: number;
}

export interface MoveOptions {
  readonly sprint?: boolean;
  readonly fly?: boolean;
  readonly downHeld?: boolean;
  readonly inLiquid?: boolean;
  readonly headInLiquid?: boolean;
  /** Y of the liquid surface above the feet; enables true buoyancy. */
  readonly liquidSurfaceY?: number | null;
  /** False in creative: air never drains, no drowning. Default true. */
  readonly takesDamage?: boolean;
  readonly climbing?: boolean;
}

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
    return moveBodyAxis(this, this.#dimensions, this.#isSolid, axis, deltaBlocks, this.#config.stepHeight ?? 0);
  }

  update(dtSeconds: number, move: Vec2, jumpHeld: boolean, options: MoveOptions = {}): void {
    // Embedded rescue: axis snapping assumes a free start, so a player
    // who ends up inside solid terrain (falling block, obstructed
    // teleport, terrain streaming in around them) can never move out
    // unaided. Push up to the first free position, up to the world
    // top; normal play is never embedded, so this is inert then.
    if (this.embedded) this.depenetrate(WORLD_HEIGHT);
    updatePlayer(this, this.#config, (axis, delta) => this.moveAxis(axis, delta), dtSeconds, move, jumpHeld, options);
  }

  get eyePosition(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.#config.eye, z: this.pos.z };
  }
}
