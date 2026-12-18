/** Mobs & entities: species data (defs), explicit FSM (fsm), pure AABB body (body), MobSystem spawning/damage. */
export {
  aabbCollides,
  aabbOverlapsBlock,
  type BodyState,
  type BodyStepResult,
  createBodyState,
  type EntityBodyConfig,
} from './entities/body';
export { stepBody } from './entities/body-step';
export { type HurtResult, type MobInit, type MobSystemConfig } from './entities/config';
export { type MobUpdateContext } from './entities/context';
export {
  HOSTILE_KINDS,
  isHostileKind,
  MOB_DEFS,
  type MobDef,
  type MobDrop,
  type MobKind,
  type MobState,
  PASSIVE_KINDS,
  type Temperament,
  yawToward,
} from './entities/defs';
export { EntityBody } from './entities/entity-body';
export {
  advanceMobFsmTimer,
  initialMobFsm,
  LOST_TARGET_SECONDS,
  type MobFsmEvent,
  type MobFsmState,
  mobFsmTimerExpired,
  transitionMobFsm,
} from './entities/fsm';
export { Mob } from './entities/mob';
export { CREATIVE_SPAWN_POLICY, type MobSpawnPolicy, SURVIVAL_SPAWN_POLICY } from './entities/policy';
export { MobSystem } from './entities/system';
