import type { ISolidityProbe, Vec2, Vec3 } from './contracts';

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
  /** Ladder climb speed (blocks/s); defaults to CLIMB_SPEED. */
  readonly climbSpeed?: number;
}

export interface MoveOptions {
  readonly sprint?: boolean;
  readonly fly?: boolean;
  readonly downHeld?: boolean;
  readonly inLiquid?: boolean;
  readonly headInLiquid?: boolean;
  /**
   * On a ladder (see interact.ts isClimbing): gravity is suspended,
   * jump climbs, downHeld descends, pushing forward climbs slower,
   * idle hangs in place. Horizontal movement still collides.
   */
  readonly climbing?: boolean;
}

/** Default ladder climb/descent speed in blocks per second. */
export const CLIMB_SPEED = 3.2;

export interface ClimbIntent {
  readonly jump?: boolean;
  readonly down?: boolean;
  /** Pushing into the ladder (forward move intent), -1..1 or boolean. */
  readonly forward?: boolean | number;
}

/**
 * Pure ladder vertical-velocity decision, shared by Player physics and
 * the interact domain so UI hints and movement never disagree.
 * Jump+down cancel; forward-only climbs at 80% speed; idle hangs (0)
 * instead of sliding, which is friendlier on touch controls.
 */
export function climbVelocity(intent: ClimbIntent, speed: number = CLIMB_SPEED): number {
  const climb = Number.isFinite(speed) && speed > 0 ? speed : CLIMB_SPEED;
  if (intent.jump && intent.down) return 0;
  if (intent.jump) return climb;
  if (intent.down) return -climb;
  const forward = typeof intent.forward === 'number' ? intent.forward : intent.forward ? 1 : 0;
  if (forward > 0.3) return climb * 0.8;
  return 0;
}

type Axis = 'x' | 'y' | 'z';

/**
 * First-person body: AABB collision, axis-separated resolution, sub-stepping,
 * 1-block auto-step, sprint/fly/swim modes, landing-impact reporting.
 * Physics depends only on an injected solidity probe (DIP), so mobs reuse
 * the same seam via EntityBody and tests use fake floors/walls.
 */
export class Player {
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  pitch = -0.2;
  onGround = false;
  /** Downward speed at the most recent landing (0 when none this frame). */
  lastLandingImpact = 0;
  /** Horizontal distance travelled since last read (footsteps). */
  distanceTravelled = 0;

  readonly #cfg: PlayerConfig;
  readonly #isSolid: ISolidityProbe;

  constructor(cfg: PlayerConfig, isSolid: ISolidityProbe) {
    this.#cfg = cfg;
    this.#isSolid = isSolid;
  }

  collides(px: number, py: number, pz: number): boolean {
    const w2 = this.#cfg.width / 2;
    const EPS = 1e-6;
    const x0 = Math.floor(px - w2);
    const x1 = Math.floor(px + w2 - EPS);
    const y0 = Math.floor(py);
    const y1 = Math.floor(py + this.#cfg.height - EPS);
    const z0 = Math.floor(pz - w2);
    const z1 = Math.floor(pz + w2 - EPS);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (this.#isSolid(x, y, z)) return true;
    return false;
  }

  overlapsBlock(bx: number, by: number, bz: number): boolean {
    const w2 = this.#cfg.width / 2;
    return (
      bx < this.pos.x + w2 &&
      bx + 1 > this.pos.x - w2 &&
      by < this.pos.y + this.#cfg.height &&
      by + 1 > this.pos.y &&
      bz < this.pos.z + w2 &&
      bz + 1 > this.pos.z - w2
    );
  }

  /** True when embedded in solid geometry (soft-lock guard). */
  get embedded(): boolean {
    return this.collides(this.pos.x, this.pos.y, this.pos.z);
  }

  /** Nudge upward until free (bounded); returns success. */
  depenetrate(maxRise = 4): boolean {
    if (!this.embedded) return true;
    const startY = this.pos.y;
    for (let dy = 0.1; dy <= maxRise; dy += 0.1) {
      if (!this.collides(this.pos.x, startY + dy, this.pos.z)) {
        this.pos.y = startY + dy;
        this.vel.y = 0;
        return true;
      }
    }
    return false;
  }

  moveAxis(axis: Axis, delta: number): boolean {
    if (delta === 0) return true;
    const p = this.pos[axis];
    this.pos[axis] += delta;
    if (this.collides(this.pos.x, this.pos.y, this.pos.z)) {
      // Auto-step: horizontal moves may climb up to stepHeight when grounded.
      const step = this.#cfg.stepHeight ?? 0;
      if (axis !== 'y' && step > 0 && this.onGround) {
        for (const rise of [0.51, 1.01]) {
          if (rise > step + 0.02) continue;
          if (!this.collides(this.pos.x, this.pos.y + rise, this.pos.z)) {
            // Must also be supported / not float into a ceiling pocket.
            this.pos.y += rise;
            return true;
          }
        }
      }
      // Contact snapping: binary-search the largest non-colliding fraction
      // so landings/walls end flush instead of up to a sub-step short
      // (which caused onGround flicker while gravity re-closed the gap).
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        this.pos[axis] = p + delta * mid;
        if (this.collides(this.pos.x, this.pos.y, this.pos.z)) hi = mid;
        else lo = mid;
      }
      this.pos[axis] = p + delta * lo;
      if (axis === 'y') {
        if (delta < 0) {
          this.onGround = true;
          if (this.vel.y < -1) this.lastLandingImpact = Math.max(this.lastLandingImpact, -this.vel.y);
        }
        this.vel.y = 0;
      }
      return false;
    }
    return true;
  }

  update(dtRaw: number, move: Vec2, jumpHeld: boolean, opts: MoveOptions = {}): void {
    if (!Number.isFinite(dtRaw) || !Number.isFinite(move.x) || !Number.isFinite(move.z)) {
      this.lastLandingImpact = 0;
      return;
    }
    const dt = Math.max(0, Math.min(dtRaw, 0.05));
    if (dt === 0) return;
    this.lastLandingImpact = 0;
    const steps = Math.max(1, Math.ceil(dt / 0.0167));
    const sdt = dt / steps;

    let f = move.z;
    let r = move.x;
    const len = Math.hypot(f, r);
    if (len > 1) {
      f /= len;
      r /= len;
    }

    const baseSpeed = opts.fly
      ? (this.#cfg.flySpeed ?? 10)
      : opts.inLiquid
        ? (this.#cfg.swimSpeed ?? 3.2)
        : opts.climbing
          ? this.#cfg.speed * 0.7
          : this.#cfg.speed * (opts.sprint ? (this.#cfg.sprintMultiplier ?? 1.65) : 1);
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const dx = (f * -sy + r * cy) * baseSpeed;
    const dz = (f * -cy + r * -sy) * baseSpeed;
    const beforeX = this.pos.x;
    const beforeZ = this.pos.z;

    for (let i = 0; i < steps; i++) {
      if (opts.fly) {
        const vertical = (jumpHeld ? baseSpeed * 0.85 : 0) - (opts.downHeld ? baseSpeed * 0.85 : 0);
        this.vel.y = vertical;
        this.onGround = false;
        this.moveAxis('y', this.vel.y * sdt);
        this.onGround = false;
        this.lastLandingImpact = 0;
      } else if (opts.climbing) {
        // Ladder: no gravity, direct vertical control. Descending onto
        // the floor still registers onGround (so the player can step
        // off at the base) but never counts as a fall.
        this.vel.y = climbVelocity(
          { jump: jumpHeld, down: opts.downHeld ?? false, forward: f },
          this.#cfg.climbSpeed ?? CLIMB_SPEED,
        );
        this.onGround = false;
        this.moveAxis('y', this.vel.y * sdt);
        this.lastLandingImpact = 0;
      } else if (opts.inLiquid) {
        const target = jumpHeld ? 3.4 : opts.downHeld ? -3.2 : -0.6;
        this.vel.y += (target - this.vel.y) * Math.min(1, sdt * 7);
        this.onGround = false;
        this.moveAxis('y', this.vel.y * sdt);
        this.onGround = false;
        this.lastLandingImpact = 0;
      } else {
        if (jumpHeld && this.onGround) {
          this.vel.y = this.#cfg.jump;
          this.onGround = false;
        }
        this.vel.y = Math.max(this.vel.y - this.#cfg.gravity * sdt, this.#cfg.terminalVelocity ?? -32);
        this.onGround = false;
        this.moveAxis('y', this.vel.y * sdt);
      }
      this.moveAxis('x', dx * sdt);
      this.moveAxis('z', dz * sdt);
    }
    this.distanceTravelled += Math.hypot(this.pos.x - beforeX, this.pos.z - beforeZ);
  }

  get eyePosition(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.#cfg.eye, z: this.pos.z };
  }
}
