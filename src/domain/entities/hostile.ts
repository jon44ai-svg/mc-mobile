import { ARROW_GRAVITY, arrowSpeed, createArrow } from '../combat';
import type { GameEvent, Vec3 } from '../contracts';
import type { MobUpdateContext } from './context';
import { yawToward } from './defs';
import { LOST_TARGET_SECONDS } from './fsm';
import type { Mob } from './mob';

export interface Targeting {
  readonly dx: number;
  readonly dz: number;
  readonly dy: number;
  readonly dist: number;
}

function shootAtPlayer(mob: Mob, ctx: MobUpdateContext, target: Targeting): number {
  mob.dispatch({ type: 'player-in-range' });
  if (mob.attackCooldown <= 0) {
    mob.startAttackCooldown(mob.def.rangedCooldown);
    const power = 0.35 + 0.25 * Math.min(1, target.dist / mob.def.rangedRange);
    const flight = target.dist / Math.max(1, arrowSpeed(power));
    const gravityDrop = 0.5 * ARROW_GRAVITY * flight * flight * 1.15;
    const origin: Vec3 = { x: mob.pos.x, y: mob.pos.y + 1.62, z: mob.pos.z };
    const aim: Vec3 = {
      x: ctx.playerPos.x - origin.x,
      y: ctx.playerPos.y + 1.2 + gravityDrop - origin.y,
      z: ctx.playerPos.z - origin.z,
    };
    ctx.shootArrow?.(createArrow(origin, aim, power, mob.id), mob);
  }
  return target.dist < 6 ? -mob.def.speed * 0.8 : 0;
}

export type WanderSpeed = (mob: Mob, dt: number, ctx: MobUpdateContext) => number;

export function hostileSpeed(
  mob: Mob,
  dt: number,
  ctx: MobUpdateContext,
  target: Targeting,
  events: GameEvent[],
  wanderSpeed: WanderSpeed,
): number {
  const perceives = target.dist <= mob.def.perceptionRadius && Math.abs(target.dy) <= 5;
  if (perceives) mob.dispatch({ type: 'perceived-player' });
  if (mob.state !== 'chase' && mob.state !== 'attack') return wanderSpeed(mob, dt, ctx);

  if (target.dist > 24 || Math.abs(target.dy) > 8) {
    const fsm = mob.fsm;
    const lost = fsm.kind === 'chase' || fsm.kind === 'attack' ? fsm.lostTimer : 0;
    mob.dispatch({
      type: 'lost-player',
      dt,
      idleSeconds: lost + dt > LOST_TARGET_SECONDS ? ctx.rng.range(1, 3) : 0,
    });
    const afterLoss: string = mob.state;
    if (afterLoss === 'idle') return wanderSpeed(mob, dt, ctx);
  } else {
    mob.dispatch({ type: 'saw-player' });
  }

  mob.steerToward(yawToward(target.dx, target.dz));
  if (mob.def.rangedRange > 0 && ctx.shootArrow && target.dist <= mob.def.rangedRange && Math.abs(target.dy) <= 5) {
    return shootAtPlayer(mob, ctx, target);
  }
  if (target.dist <= mob.def.attackRange && Math.abs(target.dy) <= 2) {
    mob.dispatch({ type: 'player-in-range' });
    if (mob.attackCooldown <= 0) {
      mob.startAttackCooldown(mob.def.attackCooldown);
      ctx.damagePlayer?.(mob.def.attackDamage, { ...mob.pos }, mob);
      events.push({ type: 'hurt', amount: mob.def.attackDamage, cause: mob.kind });
    }
    return 0;
  }
  mob.dispatch({ type: 'player-out-of-range' });
  return mob.def.speed * 1.15;
}

/** Ground wanderers/fleeing passives never stroll off a >2.5-block drop. */
