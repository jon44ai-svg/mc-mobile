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
  /**
   * @param {{width:number,height:number,eye:number,speed:number,jump:number,gravity:number}} cfg
   * @param {import('./contracts.js').ISolidityProbe} isSolid
   */
  constructor(cfg, isSolid) {
    this.cfg = cfg;
    this.isSolid = isSolid;
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.2;
    this.onGround = false;
  }

  /**
   * True when an AABB centred at (px, py, pz) - py is the feet - intersects a
   * solid voxel.
   * @param {number} px @param {number} py @param {number} pz
   * @returns {boolean}
   */
  collides(px, py, pz) {
    const w2 = this.cfg.width / 2;
    const EPS = 1e-6;
    const x0 = Math.floor(px - w2), x1 = Math.floor(px + w2 - EPS);
    const y0 = Math.floor(py), y1 = Math.floor(py + this.cfg.height - EPS);
    const z0 = Math.floor(pz - w2), z1 = Math.floor(pz + w2 - EPS);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        for (let z = z0; z <= z1; z++)
          if (this.isSolid(x, y, z)) return true;
    return false;
  }

  /**
   * True when voxel (bx,by,bz) overlaps the player body (used to forbid
   * placing a block inside yourself).
   * @param {number} bx @param {number} by @param {number} bz
   * @returns {boolean}
   */
  overlapsBlock(bx, by, bz) {
    const w2 = this.cfg.width / 2;
    return (
      bx < this.pos.x + w2 && bx + 1 > this.pos.x - w2 &&
      by < this.pos.y + this.cfg.height && by + 1 > this.pos.y &&
      bz < this.pos.z + w2 && bz + 1 > this.pos.z - w2
    );
  }

  /**
   * Move along one axis, reverting on contact.
   * @param {'x'|'y'|'z'} axis @param {number} delta
   */
  moveAxis(axis, delta) {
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
   * @param {number} dt        - seconds, caller clamps to ~0.05
   * @param {import('./contracts.js').MoveIntent} move
   * @param {boolean} jumpHeld
   */
  update(dt, move, jumpHeld) {
    const steps = Math.max(1, Math.ceil(dt / 0.0167));
    const sdt = dt / steps;

    let f = move.z;
    let r = move.x;
    const len = Math.hypot(f, r);
    if (len > 1) { f /= len; r /= len; }

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const dx = (f * -sy + r * cy) * this.cfg.speed;
    const dz = (f * -cy + r * -sy) * this.cfg.speed;

    for (let i = 0; i < steps; i++) {
      if (jumpHeld && this.onGround) {
        this.vel.y = this.cfg.jump;
        this.onGround = false;
      }
      this.vel.y = Math.max(this.vel.y - this.cfg.gravity * sdt, -30);
      this.onGround = false;
      this.moveAxis('y', this.vel.y * sdt);
      this.moveAxis('x', dx * sdt);
      this.moveAxis('z', dz * sdt);
    }
  }

  /** Eye position for the camera. @returns {{x:number,y:number,z:number}} */
  get eyePosition() {
    return { x: this.pos.x, y: this.pos.y + this.cfg.eye, z: this.pos.z };
  }
}
