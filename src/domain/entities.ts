/**
 * Mobs & entities: pure domain (zero Three/DOM imports).
 *
 * One data table (MOB_DEFS) + one temperament FSM (passive wander/flee,
 * hostile chase/attack) instead of per-species classes — species differ by
 * numbers, not code (Open/Closed: a new mob is a table row + a renderer rig).
 * Physics is an AABB body over the same ISolidityProbe seam the player uses,
 * with 1-block auto-step so mobs navigate voxel terrain without pathfinding.
 *
 * Determinism: all randomness flows through the Rng handed to update()/hurt();
 * no Math.random / Date.now anywhere in this module.
 */

import { ARROW_GRAVITY, arrowSpeed, createArrow, type ArrowProjectile } from './combat';
import type { GameEvent, ISolidityProbe, Vec3 } from './contracts';
import { Rng } from './rng';

export type MobKind = 'pig' | 'sheep' | 'bunny' | 'chicken' | 'zombie' | 'skeleton';
export type MobState = 'wander' | 'idle' | 'flee' | 'chase' | 'attack';
export type Temperament = 'passive' | 'hostile';

export const PASSIVE_KINDS: readonly MobKind[] = Object.freeze(['pig', 'sheep', 'bunny', 'chicken']);
export const HOSTILE_KINDS: readonly MobKind[] = Object.freeze(['zombie', 'skeleton']);

export interface MobDrop {
  readonly itemId: string;
  readonly count: number;
  /** (0, 1]; 1 = always. Rolled on death with the caller's Rng. */
  readonly chance: number;
}

export interface MobDef {
  readonly kind: MobKind;
  readonly temperament: Temperament;
  readonly width: number;
  readonly height: number;
  /** Wander speed, blocks/sec. Flee/chase scale this up. */
  readonly speed: number;
  readonly maxHealth: number;
  /** Melee damage per hit (half-hearts); 0 for passives. */
  readonly attackDamage: number;
  readonly attackRange: number;
  readonly attackCooldown: number;
  /** Ranged attack reach (blocks); 0 = melee only. Skeletons shoot arrows. */
  readonly rangedRange: number;
  /** Seconds between ranged shots. */
  readonly rangedCooldown: number;
  /** Hostile aggro radius (blocks, horizontal). */
  readonly perceptionRadius: number;
  readonly gravityScale: number;
  readonly terminalVelocity: number;
  /** Bunny-style hopping locomotion. */
  readonly hops: boolean;
  readonly drops: readonly MobDrop[];
}

const drop = (itemId: string, count: number, chance = 1): MobDrop => Object.freeze({ itemId, count, chance });

function def(
  partial: Partial<MobDef> &
    Pick<MobDef, 'kind' | 'temperament' | 'width' | 'height' | 'speed' | 'maxHealth' | 'drops'>,
): MobDef {
  return Object.freeze({
    attackDamage: 0,
    attackRange: 1.8,
    attackCooldown: 1,
    rangedRange: 0,
    rangedCooldown: 2,
    perceptionRadius: 16,
    gravityScale: 1,
    terminalVelocity: -32,
    hops: false,
    ...partial,
  });
}

/** Species table. Drop item ids reference config/items.ts ('meat', 'egg', …). */
export const MOB_DEFS: Readonly<Record<MobKind, MobDef>> = Object.freeze({
  pig: def({
    kind: 'pig',
    temperament: 'passive',
    width: 0.9,
    height: 0.9,
    speed: 2.2,
    maxHealth: 10,
    drops: [drop('meat', 1), drop('meat', 1, 0.5)],
  }),
  sheep: def({
    kind: 'sheep',
    temperament: 'passive',
    width: 0.9,
    height: 1.3,
    speed: 2.2,
    maxHealth: 8,
    drops: [drop('meat', 1)],
  }),
  bunny: def({
    kind: 'bunny',
    temperament: 'passive',
    width: 0.5,
    height: 0.6,
    speed: 3.1,
    maxHealth: 5,
    hops: true,
    drops: [drop('apple', 1, 0.5), drop('meat', 1, 0.5)],
  }),
  chicken: def({
    kind: 'chicken',
    temperament: 'passive',
    width: 0.4,
    height: 0.7,
    speed: 2.6,
    maxHealth: 4,
    gravityScale: 0.35,
    terminalVelocity: -2.5, // flutters down
    drops: [drop('egg', 1), drop('meat', 1, 0.5)],
  }),
  zombie: def({
    kind: 'zombie',
    temperament: 'hostile',
    width: 0.6,
    height: 1.95,
    speed: 2.8,
    maxHealth: 20,
    attackDamage: 3,
    attackCooldown: 1,
    drops: [drop('meat', 1, 0.5), drop('coal', 1, 0.3)],
  }),
  skeleton: def({
    kind: 'skeleton',
    temperament: 'hostile',
    width: 0.6,
    height: 1.9,
    speed: 3.2,
    maxHealth: 16,
    attackDamage: 2,
    attackCooldown: 0.8,
    rangedRange: 16,
    rangedCooldown: 2,
    drops: [drop('arrow', 2, 0.5), drop('string', 1, 0.5)],
  }),
});

export function isHostileKind(kind: MobKind): boolean {
  return MOB_DEFS[kind].temperament === 'hostile';
}

/** Facing convention matches Player: forward = (-sin yaw, -cos yaw). */
export function yawToward(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ---------------------------------------------------------------------------
// EntityBody: shared AABB physics (gravity, axis collision, auto-step,
// knockback). The mob analogue of Player's body, minus input/eye concerns.
// ---------------------------------------------------------------------------

export interface EntityBodyConfig {
  readonly width: number;
  readonly height: number;
  readonly gravity?: number;
  readonly jumpVelocity?: number;
  /** Max ledge height auto-stepped while grounded (1.01 = one full block). */
  readonly stepHeight?: number;
  readonly gravityScale?: number;
  readonly terminalVelocity?: number;
}

export interface BodyStepResult {
  readonly hitWall: boolean;
  readonly steppedUp: boolean;
  /** Downward speed at landing this step, 0 when no landing. */
  readonly landingImpact: number;
}

type Axis = 'x' | 'y' | 'z';

export class EntityBody {
  /** Feet-centre position (same convention as Player.pos). */
  pos: Vec3;
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  onGround = false;
  readonly width: number;
  readonly height: number;
  readonly #gravity: number;
  readonly #jumpVelocity: number;
  readonly #stepHeight: number;
  readonly #gravityScale: number;
  readonly #terminalVelocity: number;
  /** Knockback impulse, decayed separately so wish-velocity can't erase it. */
  readonly #knock: { x: number; z: number } = { x: 0, z: 0 };

  constructor(pos: Vec3, cfg: EntityBodyConfig) {
    this.pos = { ...pos };
    this.width = cfg.width;
    this.height = cfg.height;
    this.#gravity = cfg.gravity ?? 24;
    this.#jumpVelocity = cfg.jumpVelocity ?? 8.2;
    this.#stepHeight = cfg.stepHeight ?? 1.01;
    this.#gravityScale = cfg.gravityScale ?? 1;
    this.#terminalVelocity = cfg.terminalVelocity ?? -32;
  }

  collides(px: number, py: number, pz: number, isSolid: ISolidityProbe): boolean {
    const w2 = this.width / 2;
    const EPS = 1e-6;
    const x0 = Math.floor(px - w2);
    const x1 = Math.floor(px + w2 - EPS);
    const y0 = Math.floor(py);
    const y1 = Math.floor(py + this.height - EPS);
    const z0 = Math.floor(pz - w2);
    const z1 = Math.floor(pz + w2 - EPS);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) if (isSolid(x, y, z)) return true;
    return false;
  }

  overlapsBlock(bx: number, by: number, bz: number): boolean {
    const w2 = this.width / 2;
    return (
      bx < this.pos.x + w2 &&
      bx + 1 > this.pos.x - w2 &&
      by < this.pos.y + this.height &&
      by + 1 > this.pos.y &&
      bz < this.pos.z + w2 &&
      bz + 1 > this.pos.z - w2
    );
  }

  /** Horizontal knockback away from `from`, plus a small pop-up. */
  applyKnockback(from: Vec3, strength = 6): void {
    let dx = this.pos.x - from.x;
    let dz = this.pos.z - from.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) {
      dx = 0;
      dz = 1;
    } else {
      dx /= len;
      dz /= len;
    }
    this.#knock.x += dx * strength;
    this.#knock.z += dz * strength;
    if (this.onGround) this.vel.y = Math.max(this.vel.y, 3.5);
    this.onGround = false;
  }

  jump(strength = 1): void {
    if (!this.onGround) return;
    this.vel.y = this.#jumpVelocity * strength;
    this.onGround = false;
  }

  #moveAxis(
    axis: Axis,
    delta: number,
    isSolid: ISolidityProbe,
    result: { hitWall: boolean; steppedUp: boolean; landingImpact: number },
  ): void {
    if (delta === 0) return;
    const before = this.pos[axis];
    this.pos[axis] += delta;
    if (!this.collides(this.pos.x, this.pos.y, this.pos.z, isSolid)) return;
    // Auto-step: grounded horizontal moves may climb up to stepHeight.
    if (axis !== 'y' && this.#stepHeight > 0 && this.onGround) {
      for (let rise = 0.1; rise <= this.#stepHeight + 0.1; rise += 0.1) {
        const lift = Math.min(rise, this.#stepHeight);
        if (!this.collides(this.pos.x, this.pos.y + lift, this.pos.z, isSolid)) {
          this.pos.y += lift;
          result.steppedUp = true;
          return;
        }
        if (lift >= this.#stepHeight) break;
      }
    }
    this.pos[axis] = before;
    if (axis === 'y') {
      if (delta < 0) {
        this.onGround = true;
        if (this.vel.y < -1) result.landingImpact = Math.max(result.landingImpact, -this.vel.y);
      }
      this.vel.y = 0;
    } else {
      result.hitWall = true;
    }
  }

  /**
   * Advance physics. `wish` is the desired horizontal velocity (blocks/sec,
   * y ignored); knockback is added on top and decays. Sub-stepped so fast
   * falls / knockback never tunnel through a 1-block floor or wall.
   */
  step(dtRaw: number, wish: Vec3, isSolid: ISolidityProbe): BodyStepResult {
    const result = { hitWall: false, steppedUp: false, landingImpact: 0 };
    const dt = Math.max(0, Math.min(dtRaw, 0.25));
    if (dt === 0) return result;
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      const decay = Math.exp(-6 * sdt);
      this.#knock.x *= decay;
      this.#knock.z *= decay;
      this.vel.x = wish.x + this.#knock.x;
      this.vel.z = wish.z + this.#knock.z;
      this.vel.y = Math.max(this.vel.y - this.#gravity * this.#gravityScale * sdt, this.#terminalVelocity);
      this.onGround = false;
      this.#moveAxis('y', this.vel.y * sdt, isSolid, result);
      this.#moveAxis('x', this.vel.x * sdt, isSolid, result);
      this.#moveAxis('z', this.vel.z * sdt, isSolid, result);
    }
    return result;
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.vel.x, this.vel.z);
  }
}

// ---------------------------------------------------------------------------
// Mob
// ---------------------------------------------------------------------------

export class Mob {
  readonly id: number;
  readonly kind: MobKind;
  readonly def: MobDef;
  readonly body: EntityBody;
  health: number;
  yaw: number;
  /** Yaw the AI is steering toward; yaw turns toward it smoothly. */
  targetYaw: number;
  state: MobState = 'idle';
  /** Seconds left in the current state (idle/wander/flee). */
  timer: number;
  attackCooldown = 0;
  /** Seconds since spawn. */
  age = 0;
  /** Renderer hurt-flash timer; also brief damage feedback for HUD/audio. */
  hurtTimer = 0;
  /** Internal AI bookkeeping (lost-player timer, ambient sound, hopping). */
  lostTimer = 0;
  soundTimer: number;
  hopTimer = 0;

  constructor(id: number, kind: MobKind, pos: Vec3, yaw: number, initialTimer: number, soundTimer: number) {
    this.id = id;
    this.kind = kind;
    this.def = MOB_DEFS[kind];
    this.body = new EntityBody(pos, {
      width: this.def.width,
      height: this.def.height,
      gravityScale: this.def.gravityScale,
      terminalVelocity: this.def.terminalVelocity,
      jumpVelocity: this.def.hops ? 6.2 : 8.2,
    });
    this.health = this.def.maxHealth;
    this.yaw = yaw;
    this.targetYaw = yaw;
    this.timer = initialTimer;
    this.soundTimer = soundTimer;
  }

  get pos(): Vec3 {
    return this.body.pos;
  }

  get vel(): Vec3 {
    return this.body.vel;
  }

  get maxHealth(): number {
    return this.def.maxHealth;
  }

  get hostile(): boolean {
    return this.def.temperament === 'hostile';
  }

  get dead(): boolean {
    return this.health <= 0;
  }
}

// ---------------------------------------------------------------------------
// MobSystem: spawning, AI, combat intake.
// ---------------------------------------------------------------------------

export interface MobSystemConfig {
  /** Passive population cap (design range 8–12). */
  readonly passiveCap?: number;
  readonly hostileCap?: number;
  /** Seconds between spawn attempts. */
  readonly spawnInterval?: number;
  readonly minSpawnDistance?: number;
  readonly maxSpawnDistance?: number;
  /** Mobs farther than this from the player despawn silently. */
  readonly despawnDistance?: number;
  /** Block id that counts as grass for passive spawning (config BLOCK.grass). */
  readonly grassBlockId?: number;
  /** Creative mode: false = no hostiles ever spawn. Mutable for mode switch. */
  hostilesEnabled?: boolean;
  passivesEnabled?: boolean;
  /** Seed for the internal drop-roll stream when hurt() gets no Rng. */
  readonly seed?: number;
}

export interface MobUpdateContext {
  readonly isSolid: ISolidityProbe;
  /**
   * Feet Y of the surface at a column (top of the highest solid block),
   * or null when the column has no surface (void / out of world).
   */
  /** Receives integer voxel-column coordinates (the spawner floors). */
  readonly surfaceY: (x: number, z: number) => number | null;
  /**
   * Block id of the surface block at a column, or null. Required for the
   * passive-on-grass rule; when omitted, any surface counts as grass.
   */
  readonly surfaceBlockId?: (x: number, z: number) => number | null;
  readonly playerPos: Vec3;
  readonly isNight: boolean;
  readonly rng: Rng;
  /**
   * Authoritative melee-damage sink: called once per landed hostile hit.
   * A matching {type:'hurt'} GameEvent is also returned for audio/HUD —
   * apply damage in exactly one of the two places, never both.
   */
  readonly damagePlayer?: (amount: number, from: Vec3, mob: Mob) => void;
  /**
   * Ranged-attack sink (skeleton arrows, #9): called once per loosed arrow.
   * The caller owns the projectile from here — step it with combat.stepArrow
   * against the player AABB / solidity probe and apply damage on hit (so a
   * raised shield / armor can intervene). When omitted, ranged mobs fall
   * back to melee, preserving pre-Batch-1 behaviour.
   */
  readonly shootArrow?: (arrow: ArrowProjectile, mob: Mob) => void;
}

export interface HurtResult {
  readonly mob: Mob;
  readonly died: boolean;
  /** Rolled drops (empty when the mob survived). Grant via inventory. */
  readonly drops: readonly { readonly itemId: string; readonly count: number }[];
  readonly events: readonly GameEvent[];
}

const HOSTILE_SPAWN_TABLE: readonly MobKind[] = Object.freeze(['zombie', 'zombie', 'skeleton']);

export class MobSystem {
  readonly #passiveCap: number;
  readonly #hostileCap: number;
  readonly #spawnInterval: number;
  readonly #minSpawnDistance: number;
  readonly #maxSpawnDistance: number;
  readonly #despawnDistance: number;
  readonly #grassBlockId: number;
  readonly #dropRng: Rng;
  #mobs: Mob[] = [];
  #spawnTimer = 0;
  #nextId = 1;

  /** Flip on mode switch: creative disables hostile spawning. */
  hostilesEnabled: boolean;
  passivesEnabled: boolean;

  constructor(config: MobSystemConfig = {}) {
    this.#passiveCap = config.passiveCap ?? 10;
    this.#hostileCap = config.hostileCap ?? 6;
    this.#spawnInterval = config.spawnInterval ?? 1.2;
    this.#minSpawnDistance = config.minSpawnDistance ?? 10;
    this.#maxSpawnDistance = config.maxSpawnDistance ?? 28;
    this.#despawnDistance = config.despawnDistance ?? 44;
    this.#grassBlockId = config.grassBlockId ?? 1;
    this.hostilesEnabled = config.hostilesEnabled ?? true;
    this.passivesEnabled = config.passivesEnabled ?? true;
    this.#dropRng = new Rng(config.seed ?? 0x6d6f62).stream('mob-drops');
  }

  all(): readonly Mob[] {
    return this.#mobs;
  }

  get(id: number): Mob | undefined {
    return this.#mobs.find((m) => m.id === id);
  }

  count(kind?: MobKind): number {
    return kind === undefined ? this.#mobs.length : this.#mobs.filter((m) => m.kind === kind).length;
  }

  countTemperament(temperament: Temperament): number {
    return this.#mobs.filter((m) => m.def.temperament === temperament).length;
  }

  /**
   * Direct spawn (tests, scripted encounters, save restore). Bypasses caps
   * and spawn rules; the ambient spawner in update() enforces those.
   */
  spawn(kind: MobKind, pos: Vec3, rng?: Rng): Mob {
    const yaw = rng ? rng.range(-Math.PI, Math.PI) : 0;
    const mob = new Mob(this.#nextId++, kind, pos, yaw, rng ? rng.range(0.5, 2.5) : 1, rng ? rng.range(3, 9) : 6);
    this.#mobs.push(mob);
    return mob;
  }

  remove(id: number): boolean {
    const before = this.#mobs.length;
    this.#mobs = this.#mobs.filter((m) => m.id !== id);
    return this.#mobs.length !== before;
  }

  clear(): void {
    this.#mobs = [];
  }

  /**
   * Apply player damage. Passives flee from `fromPos`; hostiles aggro.
   * On death the mob is removed and drops are rolled (pass `rng` for a
   * shared deterministic stream; otherwise an internal seeded stream is used).
   * Returns null when no such (living) mob exists.
   */
  hurt(id: number, amount: number, fromPos: Vec3, rng?: Rng): HurtResult | null {
    const mob = this.get(id);
    if (!mob || mob.dead || amount <= 0) return null;
    mob.health -= amount;
    mob.hurtTimer = 0.25;
    mob.body.applyKnockback(fromPos, mob.hostile ? 5 : 6.5);
    if (mob.dead) {
      this.remove(id);
      const roll = rng ?? this.#dropRng;
      const drops: { itemId: string; count: number }[] = [];
      for (const entry of mob.def.drops) {
        if (entry.chance >= 1 || roll.chance(entry.chance)) {
          const existing = drops.find((d) => d.itemId === entry.itemId);
          if (existing) existing.count += entry.count;
          else drops.push({ itemId: entry.itemId, count: entry.count });
        }
      }
      return { mob, died: true, drops, events: [{ type: 'mob-died', kind: mob.kind }] };
    }
    if (mob.hostile) {
      mob.state = 'chase';
      mob.lostTimer = 0;
    } else {
      mob.state = 'flee';
      mob.timer = 3;
      mob.targetYaw = yawToward(mob.pos.x - fromPos.x, mob.pos.z - fromPos.z);
    }
    return { mob, died: false, drops: [], events: [{ type: 'mob-sound', kind: mob.kind }] };
  }

  /**
   * Advance spawning + AI + physics. Large dt is sub-stepped (≤0.05s chunks,
   * capped at 5s) so callers may pass raw frame time. Returns GameEvents:
   * mob-spawned / mob-sound / hurt (melee). Despawns are silent by design —
   * a dawn despawn must not look like a kill to objectives/audio.
   */
  update(dtRaw: number, ctx: MobUpdateContext): GameEvent[] {
    const events: GameEvent[] = [];
    let remaining = Math.max(0, Math.min(dtRaw, 5));
    while (remaining > 0) {
      const dt = Math.min(remaining, 0.05);
      remaining -= dt;
      this.#tick(dt, ctx, events);
    }
    return events;
  }

  #tick(dt: number, ctx: MobUpdateContext, events: GameEvent[]): void {
    // Dawn / far despawn (silent).
    this.#mobs = this.#mobs.filter((mob) => {
      if (mob.hostile && !ctx.isNight) return false;
      const dx = mob.pos.x - ctx.playerPos.x;
      const dz = mob.pos.z - ctx.playerPos.z;
      return Math.hypot(dx, dz) <= this.#despawnDistance;
    });

    this.#spawnTimer -= dt;
    if (this.#spawnTimer <= 0) {
      this.#spawnTimer = this.#spawnInterval;
      this.#trySpawn(ctx, events);
    }

    for (const mob of this.#mobs) this.#updateMob(mob, dt, ctx, events);
    this.#separate();
  }

  #trySpawn(ctx: MobUpdateContext, events: GameEvent[]): void {
    const hostileTurn = ctx.isNight && this.hostilesEnabled;
    const passiveTurn = !ctx.isNight && this.passivesEnabled;
    if (!hostileTurn && !passiveTurn) return;
    if (hostileTurn && this.countTemperament('hostile') >= this.#hostileCap) return;
    if (passiveTurn && this.countTemperament('passive') >= this.#passiveCap) return;

    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = ctx.rng.range(0, Math.PI * 2);
      const dist = ctx.rng.range(this.#minSpawnDistance, this.#maxSpawnDistance);
      // Floor to the voxel column before any world lookup: surface probes
      // are integer-column contracts (World.get returns AIR for floats,
      // which silently vetoed every ambient spawn). Spawn at column centre.
      const bx = Math.floor(ctx.playerPos.x + Math.cos(angle) * dist);
      const bz = Math.floor(ctx.playerPos.z + Math.sin(angle) * dist);
      const x = bx + 0.5;
      const z = bz + 0.5;
      const y = ctx.surfaceY(bx, bz);
      if (y === null) continue;
      if (passiveTurn && ctx.surfaceBlockId && ctx.surfaceBlockId(bx, bz) !== this.#grassBlockId) continue;
      const kind = hostileTurn
        ? (ctx.rng.pick(HOSTILE_SPAWN_TABLE) ?? 'zombie')
        : (ctx.rng.pick(PASSIVE_KINDS) ?? 'pig');
      const mobDef = MOB_DEFS[kind];
      const probe = new EntityBody({ x, y, z }, { width: mobDef.width, height: mobDef.height });
      if (probe.collides(x, y, z, ctx.isSolid)) continue;
      const mob = this.spawn(kind, { x, y, z }, ctx.rng);
      events.push({ type: 'mob-spawned', kind: mob.kind });
      return;
    }
  }

  #updateMob(mob: Mob, dt: number, ctx: MobUpdateContext, events: GameEvent[]): void {
    mob.age += dt;
    mob.hurtTimer = Math.max(0, mob.hurtTimer - dt);
    mob.attackCooldown = Math.max(0, mob.attackCooldown - dt);

    // Ambient sounds, only when close enough to plausibly hear.
    mob.soundTimer -= dt;
    if (mob.soundTimer <= 0) {
      mob.soundTimer = ctx.rng.range(4, 11);
      const d = Math.hypot(mob.pos.x - ctx.playerPos.x, mob.pos.z - ctx.playerPos.z);
      if (d <= 24) events.push({ type: 'mob-sound', kind: mob.kind });
    }

    const dx = ctx.playerPos.x - mob.pos.x;
    const dz = ctx.playerPos.z - mob.pos.z;
    const dy = ctx.playerPos.y - mob.pos.y;
    const dist = Math.hypot(dx, dz);
    let speed = 0;
    let jump = false;

    if (mob.hostile) {
      const perceives = dist <= mob.def.perceptionRadius && Math.abs(dy) <= 5;
      if (mob.state !== 'chase' && mob.state !== 'attack' && perceives) {
        mob.state = 'chase';
        mob.lostTimer = 0;
      }
      if (mob.state === 'chase' || mob.state === 'attack') {
        if (dist > 24 || Math.abs(dy) > 8) {
          mob.lostTimer += dt;
          if (mob.lostTimer > 5) {
            mob.state = 'idle';
            mob.timer = ctx.rng.range(1, 3);
          }
        } else {
          mob.lostTimer = 0;
        }
      }
      if (mob.state === 'chase' || mob.state === 'attack') {
        mob.targetYaw = yawToward(dx, dz);
        if (mob.def.rangedRange > 0 && ctx.shootArrow && dist <= mob.def.rangedRange && Math.abs(dy) <= 5) {
          // Ranged (#9): hold position at bow range, back away when crowded,
          // loose an arrow on cooldown. Aim is gravity-compensated so shots
          // land on the player's torso at range; power (hence damage) scales
          // with distance but caps below a player's full draw.
          mob.state = 'attack';
          speed = dist < 6 ? -mob.def.speed * 0.8 : 0;
          if (mob.attackCooldown <= 0) {
            mob.attackCooldown = mob.def.rangedCooldown;
            const power = 0.35 + 0.25 * Math.min(1, dist / mob.def.rangedRange);
            const flight = dist / Math.max(1, arrowSpeed(power));
            const gravityDrop = 0.5 * ARROW_GRAVITY * flight * flight * 1.15;
            const origin: Vec3 = { x: mob.pos.x, y: mob.pos.y + 1.62, z: mob.pos.z };
            const aim: Vec3 = {
              x: ctx.playerPos.x - origin.x,
              y: ctx.playerPos.y + 1.2 + gravityDrop - origin.y,
              z: ctx.playerPos.z - origin.z,
            };
            ctx.shootArrow(createArrow(origin, aim, power, mob.id), mob);
          }
        } else if (dist <= mob.def.attackRange && Math.abs(dy) <= 2) {
          mob.state = 'attack';
          if (mob.attackCooldown <= 0) {
            mob.attackCooldown = mob.def.attackCooldown;
            ctx.damagePlayer?.(mob.def.attackDamage, { ...mob.pos }, mob);
            events.push({ type: 'hurt', amount: mob.def.attackDamage, cause: mob.kind });
          }
        } else {
          mob.state = 'chase';
          speed = mob.def.speed * 1.15;
        }
      } else {
        speed = this.#wanderSpeed(mob, dt, ctx);
      }
    } else if (mob.state === 'flee') {
      mob.timer -= dt;
      speed = mob.def.speed * 1.6;
      if (mob.timer <= 0) {
        mob.state = 'idle';
        mob.timer = ctx.rng.range(2, 5);
      }
    } else {
      speed = this.#wanderSpeed(mob, dt, ctx);
    }

    // Cliff avoidance for ground wanderers/fleeing passives: never stroll
    // off a >2.5-block drop. Hostiles in chase accept falls (they're coming).
    if (speed > 0 && mob.state !== 'chase' && mob.body.onGround) {
      const aheadX = mob.pos.x - Math.sin(mob.targetYaw) * 1.3;
      const aheadZ = mob.pos.z - Math.cos(mob.targetYaw) * 1.3;
      const groundY = ctx.surfaceY(Math.floor(aheadX), Math.floor(aheadZ));
      if (groundY === null || groundY < mob.pos.y - 2.5) {
        mob.targetYaw = wrapAngle(mob.targetYaw + Math.PI + ctx.rng.range(-0.6, 0.6));
        if (mob.state === 'wander') mob.timer = Math.max(mob.timer, 1);
        speed = 0; // pause this tick while turning away
      }
    }

    // Smooth turning toward targetYaw.
    const turnRate = mob.state === 'chase' || mob.state === 'attack' ? 6 : 3.5;
    const delta = wrapAngle(mob.targetYaw - mob.yaw);
    const maxTurn = turnRate * dt;
    mob.yaw = wrapAngle(mob.yaw + Math.max(-maxTurn, Math.min(maxTurn, delta)));

    // Bunny hopping: locomotion comes in bounds.
    if (mob.def.hops && speed > 0) {
      mob.hopTimer -= dt;
      if (mob.body.onGround && mob.hopTimer <= 0) {
        jump = true;
        mob.hopTimer = ctx.rng.range(0.35, 0.7);
      }
    }

    if (jump) mob.body.jump(1);
    const wish: Vec3 = {
      x: -Math.sin(mob.yaw) * speed,
      y: 0,
      z: -Math.cos(mob.yaw) * speed,
    };
    const result = mob.body.step(dt, wish, ctx.isSolid);

    // Blocked by a wall the auto-step couldn't climb: hostiles jump at it,
    // passives turn away. (No pathfinding in v1 — steering + step + jump.)
    if (result.hitWall && mob.body.onGround && speed > 0) {
      if (mob.state === 'chase') mob.body.jump(1);
      else if (mob.state === 'wander' || mob.state === 'flee') {
        mob.targetYaw = wrapAngle(mob.targetYaw + ctx.rng.range(1.2, 2.4) * (ctx.rng.chance(0.5) ? 1 : -1));
      }
    }
  }

  /** Idle ⇄ wander FSM; returns current wish speed. */
  #wanderSpeed(mob: Mob, dt: number, ctx: MobUpdateContext): number {
    if (mob.state !== 'idle' && mob.state !== 'wander') {
      mob.state = 'idle';
      mob.timer = ctx.rng.range(1, 3);
    }
    mob.timer -= dt;
    if (mob.timer <= 0) {
      if (mob.state === 'idle') {
        mob.state = 'wander';
        mob.targetYaw = ctx.rng.range(-Math.PI, Math.PI);
        mob.timer = ctx.rng.range(2, 4);
      } else {
        mob.state = 'idle';
        mob.timer = ctx.rng.range(2, 5);
      }
    }
    return mob.state === 'wander' ? mob.def.speed : 0;
  }

  /** Gentle pairwise separation so mobs don't stack into one voxel. */
  #separate(): void {
    const mobs = this.#mobs;
    for (let i = 0; i < mobs.length; i++) {
      for (let j = i + 1; j < mobs.length; j++) {
        const a = mobs[i];
        const b = mobs[j];
        if (!a || !b) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const distSq = dx * dx + dz * dz;
        const minDist = (a.def.width + b.def.width) / 2 + 0.1;
        if (distSq > 0.0001 && distSq < minDist * minDist && Math.abs(a.pos.y - b.pos.y) < 1.5) {
          const dist = Math.sqrt(distSq);
          const push = ((minDist - dist) / dist) * 0.5;
          a.pos.x -= dx * push;
          a.pos.z -= dz * push;
          b.pos.x += dx * push;
          b.pos.z += dz * push;
        }
      }
    }
  }
}
