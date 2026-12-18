import type { MobState, Temperament } from './defs';

/**
 * Explicit mob AI finite-state machine. State is a discriminated union so
 * each variant carries exactly the data it needs (a fleeing mob has a timer
 * and a heading; a chasing mob has a lost-target timer — never both).
 * `transitionMobFsm` is pure: durations/headings that need randomness are
 * drawn by the caller and carried on the event, so transitions are
 * deterministic and unit-testable without an Rng.
 *
 * Temperament gates the graph: passives can never chase/attack, hostiles
 * can never flee. Invalid events return the state unchanged.
 */
export type MobFsmState =
  | { readonly kind: 'idle'; readonly timer: number }
  | { readonly kind: 'wander'; readonly timer: number; readonly targetYaw: number }
  | { readonly kind: 'flee'; readonly timer: number; readonly targetYaw: number }
  | { readonly kind: 'chase'; readonly lostTimer: number }
  | { readonly kind: 'attack'; readonly lostTimer: number };

export type MobFsmEvent =
  /** Took damage: passives flee from the attacker, hostiles aggro. */
  | { readonly type: 'hurt'; readonly fleeYaw: number; readonly fleeSeconds: number }
  /** Hostile noticed the player while idle/wandering. */
  | { readonly type: 'perceived-player' }
  /** Chase/attack target out of sight for another `dt`; gives up past the limit. */
  | { readonly type: 'lost-player'; readonly dt: number; readonly idleSeconds: number }
  /** Target is back in sight: clears the lost timer. */
  | { readonly type: 'saw-player' }
  /** Target within attack (melee or ranged) range. */
  | { readonly type: 'player-in-range' }
  /** Target left attack range but is still perceived. */
  | { readonly type: 'player-out-of-range' }
  /** Idle/wander/flee timer ran out; caller supplies the next state's data. */
  | {
      readonly type: 'timer-expired';
      readonly idleSeconds: number;
      readonly wanderSeconds: number;
      readonly wanderYaw: number;
    }
  /** Steering correction (cliff/wall avoidance) while wandering or fleeing. */
  | { readonly type: 'steer'; readonly targetYaw: number; readonly minTimer: number };

/** Seconds a hostile keeps hunting after losing sight before calming down. */
export const LOST_TARGET_SECONDS = 5;

export function initialMobFsm(timer: number): MobFsmState {
  return { kind: 'idle', timer };
}

function onHurt(
  state: MobFsmState,
  event: Extract<MobFsmEvent, { type: 'hurt' }>,
  temperament: Temperament,
): MobFsmState {
  if (temperament === 'passive') return { kind: 'flee', timer: event.fleeSeconds, targetYaw: event.fleeYaw };
  return state.kind === 'attack' ? { kind: 'attack', lostTimer: 0 } : { kind: 'chase', lostTimer: 0 };
}

function onLostPlayer(state: MobFsmState, event: Extract<MobFsmEvent, { type: 'lost-player' }>): MobFsmState {
  if (state.kind !== 'chase' && state.kind !== 'attack') return state;
  const lostTimer = state.lostTimer + Math.max(0, event.dt);
  if (lostTimer > LOST_TARGET_SECONDS) return { kind: 'idle', timer: event.idleSeconds };
  return { kind: state.kind, lostTimer };
}

function onTimerExpired(state: MobFsmState, event: Extract<MobFsmEvent, { type: 'timer-expired' }>): MobFsmState {
  switch (state.kind) {
    case 'idle':
      return { kind: 'wander', timer: event.wanderSeconds, targetYaw: event.wanderYaw };
    case 'wander':
    case 'flee':
      return { kind: 'idle', timer: event.idleSeconds };
    case 'chase':
    case 'attack':
      return state;
  }
}

function onSteer(state: MobFsmState, event: Extract<MobFsmEvent, { type: 'steer' }>): MobFsmState {
  if (state.kind !== 'wander' && state.kind !== 'flee') return state;
  return { kind: state.kind, timer: Math.max(state.timer, event.minTimer), targetYaw: event.targetYaw };
}

export function transitionMobFsm(state: MobFsmState, event: MobFsmEvent, temperament: Temperament): MobFsmState {
  switch (event.type) {
    case 'hurt':
      return onHurt(state, event, temperament);
    case 'perceived-player':
      if (temperament !== 'hostile') return state;
      return state.kind === 'idle' || state.kind === 'wander' ? { kind: 'chase', lostTimer: 0 } : state;
    case 'lost-player':
      return onLostPlayer(state, event);
    case 'saw-player':
      return state.kind === 'chase' || state.kind === 'attack' ? { kind: state.kind, lostTimer: 0 } : state;
    case 'player-in-range':
      if (temperament !== 'hostile') return state;
      return state.kind === 'chase' || state.kind === 'attack' ? { kind: 'attack', lostTimer: state.lostTimer } : state;
    case 'player-out-of-range':
      return state.kind === 'attack' ? { kind: 'chase', lostTimer: state.lostTimer } : state;
    case 'timer-expired':
      return onTimerExpired(state, event);
    case 'steer':
      return onSteer(state, event);
  }
}

/** Advance an idle/wander/flee timer; chase/attack have no such timer. */
export function advanceMobFsmTimer(state: MobFsmState, dt: number): MobFsmState {
  const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  switch (state.kind) {
    case 'idle':
      return { kind: 'idle', timer: state.timer - step };
    case 'wander':
    case 'flee':
      return { kind: state.kind, timer: state.timer - step, targetYaw: state.targetYaw };
    case 'chase':
    case 'attack':
      return state;
  }
}

export function mobFsmTimerExpired(state: MobFsmState): boolean {
  return (state.kind === 'idle' || state.kind === 'wander' || state.kind === 'flee') && state.timer <= 0;
}

export function mobStateKind(state: MobFsmState): MobState {
  return state.kind;
}
