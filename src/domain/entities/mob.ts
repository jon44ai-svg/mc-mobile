import type { Vec3 } from '../contracts';
import { finiteOr, turnYawToward } from './body';
import type { MobInit } from './config';
import { MOB_DEFS, wrapAngle, type MobDef, type MobKind, type MobState } from './defs';
import { EntityBody } from './entity-body';
import { advanceMobFsmTimer, initialMobFsm, transitionMobFsm, type MobFsmEvent, type MobFsmState } from './fsm';
import { HURT_FLASH_SECONDS, KNOCKBACK_STRENGTH_HOSTILE, KNOCKBACK_STRENGTH_PASSIVE } from './tuning';

export class Mob {
  readonly id: number;
  readonly kind: MobKind;
  readonly def: MobDef;
  readonly body: EntityBody;
  #health: number;
  #yaw: number;
  #steerYaw: number;
  #fsm: MobFsmState;
  #attackCooldown = 0;
  #age = 0;
  #hurtTimer = 0;
  #soundTimer: number;
  #hopTimer = 0;

  constructor(init: MobInit) {
    if (!Number.isInteger(init.id) || init.id <= 0)
      throw new RangeError(`mob id must be a positive integer: ${init.id}`);
    if (![init.pos.x, init.pos.y, init.pos.z, init.yaw].every(Number.isFinite))
      throw new RangeError('mob position/yaw must be finite');
    this.id = init.id;
    this.kind = init.kind;
    this.def = MOB_DEFS[init.kind];
    this.body = new EntityBody(init.pos, this.def);
    this.#health = this.def.maxHealth;
    this.#yaw = wrapAngle(init.yaw);
    this.#steerYaw = this.#yaw;
    this.#fsm = initialMobFsm(Math.max(0, finiteOr(init.initialIdleSeconds, 0)));
    this.#soundTimer = Math.max(0, finiteOr(init.initialSoundSeconds, 0));
  }

  get pos(): Vec3 {
    return this.body.pos;
  }

  get vel(): Vec3 {
    return this.body.vel;
  }

  get health(): number {
    return this.#health;
  }

  get maxHealth(): number {
    return this.def.maxHealth;
  }

  get hostile(): boolean {
    return this.def.temperament === 'hostile';
  }

  get dead(): boolean {
    return this.#health <= 0;
  }

  get yaw(): number {
    return this.#yaw;
  }

  get steerYaw(): number {
    return this.#steerYaw;
  }

  get state(): MobState {
    return this.#fsm.kind;
  }

  get fsm(): MobFsmState {
    return this.#fsm;
  }

  get age(): number {
    return this.#age;
  }

  get hurtTimer(): number {
    return this.#hurtTimer;
  }

  /** 1 at the instant of the hit, decaying to 0; drives flash tint + pulse. */
  get hurtFlashFraction(): number {
    return Math.min(1, Math.max(0, this.#hurtTimer / HURT_FLASH_SECONDS));
  }

  get attackCooldown(): number {
    return this.#attackCooldown;
  }

  dispatch(event: MobFsmEvent): void {
    this.#fsm = transitionMobFsm(this.#fsm, event, this.def.temperament);
    if (this.#fsm.kind === 'wander' || this.#fsm.kind === 'flee') this.#steerYaw = this.#fsm.targetYaw;
  }

  advanceFsmTimer(dt: number): void {
    this.#fsm = advanceMobFsmTimer(this.#fsm, dt);
  }

  steerToward(yaw: number): void {
    this.#steerYaw = yaw;
  }

  faceYaw(yaw: number): void {
    this.#yaw = yaw;
    this.#steerYaw = yaw;
  }

  turn(dt: number, rate: number): void {
    this.#yaw = turnYawToward(this.#yaw, this.#steerYaw, rate, dt);
  }

  takeDamage(amount: number, fromPos: Vec3): boolean {
    this.#health -= amount;
    this.#hurtTimer = HURT_FLASH_SECONDS;
    this.body.applyKnockback(fromPos, this.hostile ? KNOCKBACK_STRENGTH_HOSTILE : KNOCKBACK_STRENGTH_PASSIVE);
    return this.dead;
  }

  startAttackCooldown(seconds: number): void {
    this.#attackCooldown = seconds;
  }

  advanceTimers(dt: number): boolean {
    this.#age += dt;
    this.#hurtTimer = Math.max(0, this.#hurtTimer - dt);
    this.#attackCooldown = Math.max(0, this.#attackCooldown - dt);
    this.#soundTimer -= dt;
    return this.#soundTimer <= 0;
  }

  resetSoundTimer(seconds: number): void {
    this.#soundTimer = seconds;
  }

  hopDue(dt: number): boolean {
    this.#hopTimer -= dt;
    return this.body.onGround && this.#hopTimer <= 0;
  }

  resetHopTimer(seconds: number): void {
    this.#hopTimer = seconds;
  }
}
