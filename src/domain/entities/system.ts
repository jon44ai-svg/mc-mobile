import type { GameEvent, Vec3 } from '../contracts';
import { Rng } from '../rng';
import { separateMobs, updateMob } from './ai';
import type { HurtResult, MobSystemConfig, MobSystemState, ResolvedMobConfig } from './config';
import type { MobUpdateContext } from './context';
import { yawToward, type MobKind, type Temperament } from './defs';
import { Mob } from './mob';
import type { MobSpawnPolicy } from './policy';
import { rollMobDrops, trySpawnMob } from './spawn';

export class MobSystem {
  readonly #cfg: ResolvedMobConfig;
  readonly #dropRng: Rng;
  readonly #state: MobSystemState;

  constructor(config: MobSystemConfig = {}) {
    this.#cfg = {
      passiveCap: config.passiveCap ?? 10,
      hostileCap: config.hostileCap ?? 6,
      spawnInterval: config.spawnInterval ?? 1.2,
      minSpawnDistance: config.minSpawnDistance ?? 10,
      maxSpawnDistance: config.maxSpawnDistance ?? 28,
      despawnDistance: config.despawnDistance ?? 44,
      grassBlockId: config.grassBlockId ?? 1,
      seed: config.seed ?? 0x6d6f62,
    };
    this.#state = {
      mobs: [],
      spawnTimer: 0,
      nextId: 1,
      policy: config.spawnPolicy ?? {
        hostilesEnabled: config.hostilesEnabled ?? true,
        passivesEnabled: config.passivesEnabled ?? true,
      },
    };
    this.#dropRng = new Rng(this.#cfg.seed).stream('mob-drops');
  }

  get spawnPolicy(): MobSpawnPolicy {
    return this.#state.policy;
  }

  setSpawnPolicy(policy: MobSpawnPolicy): void {
    this.#state.policy = policy;
  }

  set passivesEnabled(enabled: boolean) {
    this.#state.policy = { ...this.#state.policy, passivesEnabled: enabled };
  }

  all(): readonly Mob[] {
    return this.#state.mobs;
  }

  get(id: number): Mob | undefined {
    return this.#state.mobs.find((m) => m.id === id);
  }

  count(kind?: MobKind): number {
    return kind === undefined ? this.#state.mobs.length : this.#state.mobs.filter((m) => m.kind === kind).length;
  }

  countTemperament(temperament: Temperament): number {
    return this.#state.mobs.filter((m) => m.def.temperament === temperament).length;
  }

  // Direct spawn bypasses caps/rules (tests, scripted encounters, save restore).
  spawn(kind: MobKind, pos: Vec3, rng?: Rng): Mob {
    const mob = new Mob({
      id: this.#state.nextId++,
      kind,
      pos,
      yaw: rng ? rng.range(-Math.PI, Math.PI) : 0,
      initialIdleSeconds: rng ? rng.range(0.5, 2.5) : 1,
      initialSoundSeconds: rng ? rng.range(3, 9) : 6,
    });
    this.#state.mobs.push(mob);
    return mob;
  }

  remove(id: number): boolean {
    const before = this.#state.mobs.length;
    this.#state.mobs = this.#state.mobs.filter((m) => m.id !== id);
    return this.#state.mobs.length !== before;
  }

  clear(): void {
    this.#state.mobs = [];
  }

  // Non-finite amounts are rejected: NaN health would never read as dead.
  hurt(id: number, amount: number, fromPos: Vec3, rng?: Rng): HurtResult | null {
    const mob = this.get(id);
    if (!mob || mob.dead || !Number.isFinite(amount) || amount <= 0) return null;
    if (mob.takeDamage(amount, fromPos)) {
      this.remove(id);
      return {
        mob,
        died: true,
        drops: rollMobDrops(mob, rng ?? this.#dropRng),
        events: [{ type: 'mob-died', kind: mob.kind }],
      };
    }
    mob.dispatch({
      type: 'hurt',
      fleeYaw: yawToward(mob.pos.x - fromPos.x, mob.pos.z - fromPos.z),
      fleeSeconds: 3,
    });
    return { mob, died: false, drops: [], events: [{ type: 'mob-sound', kind: mob.kind }] };
  }

  update(dtRaw: number, ctx: MobUpdateContext): GameEvent[] {
    const events: GameEvent[] = [];
    let remaining = Number.isFinite(dtRaw) ? Math.max(0, Math.min(dtRaw, 5)) : 0;
    while (remaining > 0) {
      const dt = Math.min(remaining, 0.05);
      remaining -= dt;
      this.#tick(dt, ctx, events);
    }
    return events;
  }

  #tick(dt: number, ctx: MobUpdateContext, events: GameEvent[]): void {
    const state = this.#state;
    state.mobs = state.mobs.filter((mob) => {
      if (mob.hostile && !ctx.isNight) return false;
      return Math.hypot(mob.pos.x - ctx.playerPos.x, mob.pos.z - ctx.playerPos.z) <= this.#cfg.despawnDistance;
    });
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      state.spawnTimer = this.#cfg.spawnInterval;
      trySpawnMob(
        {
          policy: state.policy,
          cfg: this.#cfg,
          countTemperament: (t) => this.countTemperament(t),
          spawn: (kind, pos, rng) => this.spawn(kind, pos, rng),
        },
        ctx,
        events,
      );
    }
    for (const mob of state.mobs) updateMob(mob, dt, ctx, events);
    separateMobs(state.mobs);
  }
}
