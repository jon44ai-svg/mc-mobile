/** Health/hunger model for opt-in survival. Pure rules, no rendering. */
export class Vitals {
  health: number;
  hunger: number;
  readonly maxHealth = 20;
  readonly maxHunger = 20;
  #hungerTimer = 0;
  #regenTimer = 0;

  constructor(health = 20, hunger = 20) {
    this.health = Number.isFinite(health) ? Math.max(0, Math.min(this.maxHealth, health)) : this.maxHealth;
    this.hunger = Number.isFinite(hunger) ? Math.max(0, Math.min(this.maxHunger, hunger)) : this.maxHunger;
  }

  get dead(): boolean {
    return this.health <= 0;
  }

  damage(amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0 || this.dead) return 0;
    const dealt = Math.min(this.health, amount);
    this.health -= dealt;
    return dealt;
  }

  heal(amount: number): void {
    if (!this.dead && Number.isFinite(amount) && amount > 0)
      this.health = Math.min(this.maxHealth, this.health + amount);
  }

  eat(food: number): boolean {
    if (!Number.isFinite(food) || food <= 0 || this.hunger >= this.maxHunger) return false;
    this.hunger = Math.min(this.maxHunger, this.hunger + food);
    return true;
  }

  /** Fall damage from landing impact speed (blocks/sec downward). */
  static fallDamage(impactSpeed: number): number {
    if (!Number.isFinite(impactSpeed) || impactSpeed <= 12) return 0;
    return Math.floor((impactSpeed - 12) * 0.9);
  }

  /**
   * Tick hunger/regen/starvation. `exertion` 0..1 (sprinting/mining faster).
   * Returns damage dealt this tick by starvation.
   */
  tick(dt: number, exertion: number): number {
    if (this.dead || !Number.isFinite(dt) || dt <= 0) return 0;
    exertion = Number.isFinite(exertion) ? Math.max(0, Math.min(1, exertion)) : 0;
    this.#hungerTimer += dt * (0.35 + exertion);
    if (this.#hungerTimer >= 45) {
      this.#hungerTimer = 0;
      this.hunger = Math.max(0, this.hunger - 1);
    }
    let starved = 0;
    this.#regenTimer += dt;
    if (this.#regenTimer >= 4) {
      this.#regenTimer = 0;
      if (this.hunger >= 18 && this.health < this.maxHealth) {
        this.heal(1);
        this.hunger = Math.max(0, this.hunger - 0.5);
      } else if (this.hunger <= 0 && this.health > 2) {
        starved = this.damage(1);
      }
    }
    return starved;
  }

  reset(): void {
    this.health = this.maxHealth;
    this.hunger = this.maxHunger;
    this.#hungerTimer = 0;
    this.#regenTimer = 0;
  }
}
