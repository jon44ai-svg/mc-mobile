/**
 * Mobs & entities: pure domain. Species are data (defs), AI is an explicit
 * FSM (fsm) driven by events, physics is pure functions over a body state
 * record (body), and MobSystem owns spawning/despawning/damage intake.
 */
export * from './entities/body';
export * from './entities/body-step';
export * from './entities/entity-body';
export * from './entities/config';
export * from './entities/context';
export * from './entities/defs';
export * from './entities/fsm';
export * from './entities/mob';
export * from './entities/policy';
export * from './entities/system';
