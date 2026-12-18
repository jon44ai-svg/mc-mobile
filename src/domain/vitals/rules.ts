/**
 * Health/hunger rules. Mode differences are an injected policy, not mode
 * checks: the application passes SURVIVAL_POLICY or CREATIVE_POLICY (and
 * setPolicy on mode switch) instead of gating every call site.
 */
export interface SurvivalPolicy {
  readonly damageable: boolean;
  readonly hungerDrains: boolean;
  readonly regenerates: boolean;
}

export const SURVIVAL_POLICY: SurvivalPolicy = Object.freeze({
  damageable: true,
  hungerDrains: true,
  regenerates: true,
});
export const CREATIVE_POLICY: SurvivalPolicy = Object.freeze({
  damageable: false,
  hungerDrains: false,
  regenerates: false,
});

export const MAX_HEALTH = 20;
export const MAX_HUNGER = 20;
const HUNGER_DRAIN_SECONDS = 45;
const REGEN_INTERVAL_SECONDS = 4;
const REGEN_HUNGER_THRESHOLD = 18;
const STARVATION_FLOOR_HEALTH = 2;
const FALL_DAMAGE_SAFE_SPEED = 12;
const FALL_DAMAGE_PER_SPEED = 0.9;
const MAX_TICK_SECONDS = 3600;

export interface VitalsState {
  health: number;
  hunger: number;
  hungerTimerSeconds: number;
  regenTimerSeconds: number;
}

const clampVital = (value: number, max: number): number =>
  Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : max;

export function createVitalsState(health = MAX_HEALTH, hunger = MAX_HUNGER): VitalsState {
  return {
    health: clampVital(health, MAX_HEALTH),
    hunger: clampVital(hunger, MAX_HUNGER),
    hungerTimerSeconds: 0,
    regenTimerSeconds: 0,
  };
}

export function vitalsDead(state: VitalsState): boolean {
  return state.health <= 0;
}

export function damageVitals(state: VitalsState, amount: number, policy: SurvivalPolicy): number {
  if (!policy.damageable || !Number.isFinite(amount) || amount <= 0 || vitalsDead(state)) return 0;
  const dealt = Math.min(state.health, amount);
  state.health -= dealt;
  return dealt;
}

export function healVitals(state: VitalsState, amount: number): void {
  if (!vitalsDead(state) && Number.isFinite(amount) && amount > 0) {
    state.health = Math.min(MAX_HEALTH, state.health + amount);
  }
}

export function eatVitals(state: VitalsState, food: number): boolean {
  if (vitalsDead(state) || !Number.isFinite(food) || food <= 0 || state.hunger >= MAX_HUNGER) return false;
  state.hunger = Math.min(MAX_HUNGER, state.hunger + food);
  return true;
}

export function fallDamageForImpact(impactSpeed: number): number {
  if (!Number.isFinite(impactSpeed) || impactSpeed <= FALL_DAMAGE_SAFE_SPEED) return 0;
  return Math.floor((impactSpeed - FALL_DAMAGE_SAFE_SPEED) * FALL_DAMAGE_PER_SPEED);
}

/**
 * Hunger/regen/starvation tick. Timers keep their remainder, so a large
 * dt drains/regens multiple steps instead of silently dropping overflow.
 * Returns starvation damage dealt.
 */
export function tickVitals(state: VitalsState, dtRaw: number, exertion: number, policy: SurvivalPolicy): number {
  if (vitalsDead(state) || !Number.isFinite(dtRaw) || dtRaw <= 0) return 0;
  const dt = Math.min(dtRaw, MAX_TICK_SECONDS);
  const effort = Number.isFinite(exertion) ? Math.max(0, Math.min(1, exertion)) : 0;
  if (policy.hungerDrains) {
    state.hungerTimerSeconds += dt * (0.35 + effort);
    while (state.hungerTimerSeconds >= HUNGER_DRAIN_SECONDS) {
      state.hungerTimerSeconds -= HUNGER_DRAIN_SECONDS;
      state.hunger = Math.max(0, state.hunger - 1);
    }
  }
  let starved = 0;
  state.regenTimerSeconds += dt;
  while (state.regenTimerSeconds >= REGEN_INTERVAL_SECONDS) {
    state.regenTimerSeconds -= REGEN_INTERVAL_SECONDS;
    if (policy.regenerates && state.hunger >= REGEN_HUNGER_THRESHOLD && state.health < MAX_HEALTH) {
      healVitals(state, 1);
      state.hunger = Math.max(0, state.hunger - 0.5);
    } else if (policy.hungerDrains && state.hunger <= 0 && state.health > STARVATION_FLOOR_HEALTH) {
      starved += damageVitals(state, 1, policy);
    }
  }
  return starved;
}
