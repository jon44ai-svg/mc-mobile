/** Health/hunger rules with injected SurvivalPolicy (no mode checks). */
export {
  createVitalsState,
  damageVitals,
  eatVitals,
  fallDamageForImpact,
  healVitals,
  MAX_HEALTH,
  MAX_HUNGER,
  type SurvivalPolicy,
  tickVitals,
  vitalsDead,
  type VitalsState,
} from './vitals/rules';
export {
  damageBearingRad,
  damageFlashOpacity,
  DISPLAY_MAX_HEALTH,
  DISPLAY_MAX_HUNGER,
  isLowHealth,
  pipFills,
  pipKind,
  type PipKind,
  REGEN_HUNGER_MIN,
  regenState,
  type RegenState,
} from './vitals/display';
import { GAME_MODE_POLICY } from '../config/game-mode';
import {
  MAX_HEALTH,
  MAX_HUNGER,
  createVitalsState,
  damageVitals,
  eatVitals,
  fallDamageForImpact,
  healVitals,
  tickVitals,
  vitalsDead,
  type SurvivalPolicy,
  type VitalsState,
} from './vitals/rules';

export class Vitals {
  readonly #state: VitalsState;
  #policy: SurvivalPolicy;
  readonly maxHealth = MAX_HEALTH;
  readonly maxHunger = MAX_HUNGER;

  constructor(health = MAX_HEALTH, hunger = MAX_HUNGER, policy: SurvivalPolicy = GAME_MODE_POLICY.survival) {
    this.#state = createVitalsState(health, hunger);
    this.#policy = policy;
  }

  get state(): VitalsState {
    return this.#state;
  }

  get policy(): SurvivalPolicy {
    return this.#policy;
  }

  setPolicy(policy: SurvivalPolicy): void {
    this.#policy = policy;
  }

  get health(): number {
    return this.#state.health;
  }

  get hunger(): number {
    return this.#state.hunger;
  }

  get dead(): boolean {
    return vitalsDead(this.#state);
  }

  damage(amount: number): number {
    return damageVitals(this.#state, amount, this.#policy);
  }

  heal(amount: number): void {
    healVitals(this.#state, amount);
  }

  eat(food: number): boolean {
    return eatVitals(this.#state, food);
  }

  static fallDamage(impactSpeed: number): number {
    return fallDamageForImpact(impactSpeed);
  }

  tick(dt: number, exertion: number): number {
    return tickVitals(this.#state, dt, exertion, this.#policy);
  }

  reset(): void {
    this.#state.health = MAX_HEALTH;
    this.#state.hunger = MAX_HUNGER;
    this.#state.hungerTimerSeconds = 0;
    this.#state.regenTimerSeconds = 0;
  }
}
