import { BLOCK } from '../../config/blocks';
import type { GameEvent, Vec3 } from '../contracts';
import type { Mob } from './mob';
import type { MobSpawnPolicy } from './policy';

export interface MobSystemConfig {
  readonly passiveCap?: number;
  readonly hostileCap?: number;
  readonly spawnInterval?: number;
  readonly minSpawnDistance?: number;
  readonly maxSpawnDistance?: number;
  readonly despawnDistance?: number;
  readonly grassBlockId?: number;
  readonly spawnPolicy?: MobSpawnPolicy;
  /** @deprecated Use spawnPolicy; kept for existing callers. */
  readonly hostilesEnabled?: boolean;
  /** @deprecated Use spawnPolicy; kept for existing callers. */
  readonly passivesEnabled?: boolean;
  readonly seed?: number;
}

export interface HurtResult {
  readonly mob: Mob;
  readonly died: boolean;
  readonly drops: readonly { readonly itemId: string; readonly count: number }[];
  readonly events: readonly GameEvent[];
}

/** MobSystemConfig with every default resolved. */
export type ResolvedMobConfig = Required<Omit<MobSystemConfig, 'spawnPolicy' | 'hostilesEnabled' | 'passivesEnabled'>>;

export interface MobSystemState {
  mobs: Mob[];
  spawnTimer: number;
  nextId: number;
  policy: MobSpawnPolicy;
}

import type { MobKind } from './defs';

export interface MobInit {
  readonly id: number;
  readonly kind: MobKind;
  readonly pos: Vec3;
  readonly yaw: number;
  readonly initialIdleSeconds: number;
  readonly initialSoundSeconds: number;
}

import {
  DEFAULT_DESPAWN_DISTANCE,
  DEFAULT_HOSTILE_CAP,
  DEFAULT_MAX_SPAWN_DISTANCE,
  DEFAULT_MIN_SPAWN_DISTANCE,
  DEFAULT_PASSIVE_CAP,
  DEFAULT_SPAWN_INTERVAL_SECONDS,
  MOB_DROP_SEED,
} from './tuning';

export function resolveMobConfig(config: MobSystemConfig): ResolvedMobConfig {
  return {
    passiveCap: config.passiveCap ?? DEFAULT_PASSIVE_CAP,
    hostileCap: config.hostileCap ?? DEFAULT_HOSTILE_CAP,
    spawnInterval: config.spawnInterval ?? DEFAULT_SPAWN_INTERVAL_SECONDS,
    minSpawnDistance: config.minSpawnDistance ?? DEFAULT_MIN_SPAWN_DISTANCE,
    maxSpawnDistance: config.maxSpawnDistance ?? DEFAULT_MAX_SPAWN_DISTANCE,
    despawnDistance: config.despawnDistance ?? DEFAULT_DESPAWN_DISTANCE,
    grassBlockId: config.grassBlockId ?? BLOCK.grass,
    seed: config.seed ?? MOB_DROP_SEED,
  };
}
