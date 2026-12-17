import type { ISolidityProbe, Vec2, Vec3 } from './contracts';

export interface PlayerConfig {
  readonly width: number;
  readonly height: number;
  readonly eye: number;
  readonly speed: number;
  readonly jump: number;
  readonly gravity: number;
}

type Axis = 'x' | 'y' | 'z';

/**
 * First-person player body: AABB collision with axis-separated resolution and
 * sub-stepping (never tunnels, never falls through).
 *
 * Dependency Inversion: the body does not know about World. It receives an
 * ISolidityProbe - any function (x,y,z)=>boolean - so physics can be unit
 * tested against a fake floor/wall and reused with other collision schemes.
 *
 * Vectors are plain {x,y,z} objects: the domain layer has zero rendering
 * dependencies.
 */
export class Player {
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  pitch = -0.2;
  onGround = false;

  readonly #cfg: PlayerConfig;
  readonly #isSolid: ISolidityProbe;

  constructor(cfg: PlayerConfig, isSolid: ISolidityProbe) {
    this.#cfg = cfg;
    this.#isSolid = isSolid;
  }

  /**
   * True when an AABB centred at (px, py, pz) - py is the feet - intersects a
   * solid voxel.
   */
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

  /**
   * True when voxel (bx,by,bz) overlaps the player body (used to forbid
   * placing a block inside yourself).
   */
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

  /** Move along one axis, reverting on contact. */
  moveAxis(axis: Axis, delta: number): void {
    if (delta === 0) return;
    const p = this.pos[axis];
    this.pos[axis] += delta;
    if (this.collides(this.pos.x, this.pos.y, this.pos.z)) {
      this.pos[axis] = p;
      if (axis === 'y') {
        if (delta < 0) this.onGround = true;
        this.vel.y = 0;
      }
    }
  }

  /**
   * Integrate one frame of movement.
   * `dt` is seconds; the caller clamps it to ~0.05.
   */
  update(dt: number, move: Vec2, jumpHeld: boolean): void {
    const steps = Math.max(1, Math.ceil(dt / 0.0167));
    const sdt = dt / steps;

    let f = move.z;
    let r = move.x;
    const len = Math.hypot(f, r);
    if (len > 1) {
      f /= len;
      r /= len;
    }

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const dx = (f * -sy + r * cy) * this.#cfg.speed;
    const dz = (f * -cy + r * -sy) * this.#cfg.speed;

    for (let i = 0; i < steps; i++) {
      if (jumpHeld && this.onGround) {
        this.vel.y = this.#cfg.jump;
        this.onGround = false;
      }
      this.vel.y = Math.max(this.vel.y - this.#cfg.gravity * sdt, -30);
      this.onGround = false;
      this.moveAxis('y', this.vel.y * sdt);
      this.moveAxis('x', dx * sdt);
      this.moveAxis('z', dz * sdt);
    }
  }

  /** Eye position for the camera. */
  get eyePosition(): Vec3 {
    return { x: this.pos.x, y: this.pos.y + this.#cfg.eye, z: this.pos.z };
  }
}
