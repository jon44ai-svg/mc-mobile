import { SWIM } from '../../config/swim';
import type { GameEvent, ILiquidProbe, Vec3 } from '../contracts';
import type { MobUpdateContext } from './context';
import { wrapAngle } from './defs';
import { mobFsmTimerExpired } from './fsm';
import { hostileSpeed, type Targeting } from './hostile';
import type { Mob } from './mob';
import {
  AMBIENT_SOUND_RADIUS,
  CLIFF_LOOKAHEAD_BLOCKS,
  CLIFF_MAX_DROP_BLOCKS,
  FLEE_SPEED_MULTIPLIER,
  TURN_RATE_CALM,
  TURN_RATE_HOSTILE,
} from './tuning';

/** Idle ⇄ wander (and flee expiry): advance timer, dispatch on expiry, return wish speed. */
function wanderSpeed(mob: Mob, dt: number, ctx: MobUpdateContext): number {
  if (mob.state !== 'idle' && mob.state !== 'wander') return 0;
  mob.advanceFsmTimer(dt);
  if (mobFsmTimerExpired(mob.fsm)) {
    // Draw only the values the transition will use, in the original order,
    // so seeded runs stay bit-identical to the pre-FSM implementation.
    if (mob.state === 'idle') {
      const wanderYaw = ctx.rng.range(-Math.PI, Math.PI);
      mob.dispatch({ type: 'timer-expired', idleSeconds: 0, wanderSeconds: ctx.rng.range(2, 4), wanderYaw });
    } else {
      mob.dispatch({ type: 'timer-expired', idleSeconds: ctx.rng.range(2, 5), wanderSeconds: 0, wanderYaw: 0 });
    }
  }
  return mob.state === 'wander' ? mob.def.speed : 0;
}

function fleeSpeed(mob: Mob, dt: number, ctx: MobUpdateContext): number {
  mob.advanceFsmTimer(dt);
  if (mobFsmTimerExpired(mob.fsm)) {
    mob.dispatch({
      type: 'timer-expired',
      idleSeconds: ctx.rng.range(2, 5),
      wanderSeconds: 0,
      wanderYaw: mob.steerYaw,
    });
  }
  return mob.def.speed * FLEE_SPEED_MULTIPLIER;
}

function avoidCliff(mob: Mob, ctx: MobUpdateContext, speed: number): number {
  if (speed <= 0 || mob.state === 'chase' || !mob.body.onGround) return speed;
  const aheadX = mob.pos.x - Math.sin(mob.steerYaw) * CLIFF_LOOKAHEAD_BLOCKS;
  const aheadZ = mob.pos.z - Math.cos(mob.steerYaw) * CLIFF_LOOKAHEAD_BLOCKS;
  const groundY = ctx.surfaceY(Math.floor(aheadX), Math.floor(aheadZ));
  if (groundY !== null && groundY >= mob.pos.y - CLIFF_MAX_DROP_BLOCKS) return speed;
  const targetYaw = wrapAngle(mob.steerYaw + Math.PI + ctx.rng.range(-0.6, 0.6));
  mob.dispatch({ type: 'steer', targetYaw, minTimer: mob.state === 'wander' ? 1 : 0 });
  mob.steerToward(targetYaw);
  return 0;
}

/**
 * Mob update context plus the swimming probe. `liquidAt` is optional
 * until the application wires it (world-systems: blockAt === water);
 * without it mobs keep the old sink-to-the-floor behaviour.
 */
export type MobSwimContext = MobUpdateContext & { readonly liquidAt?: ILiquidProbe };

const MAX_LIQUID_SCAN_BLOCKS = 8;

/** Y of the liquid surface above the mob's feet, or null when dry. */
function liquidSurfaceYAt(mob: Mob, ctx: MobSwimContext): number | null {
  if (!ctx.liquidAt) return null;
  const bx = Math.floor(mob.pos.x);
  const bz = Math.floor(mob.pos.z);
  let by = Math.floor(mob.pos.y);
  if (!ctx.liquidAt(bx, by, bz)) return null;
  for (let i = 0; i < MAX_LIQUID_SCAN_BLOCKS && ctx.liquidAt(bx, by + 1, bz); i++) by++;
  return by + 1;
}

export function updateMob(mob: Mob, dt: number, ctx: MobSwimContext, events: GameEvent[]): void {
  if (mob.advanceTimers(dt)) {
    mob.resetSoundTimer(ctx.rng.range(4, 11));
    const distanceToPlayer = Math.hypot(mob.pos.x - ctx.playerPos.x, mob.pos.z - ctx.playerPos.z);
    if (distanceToPlayer <= AMBIENT_SOUND_RADIUS) events.push({ type: 'mob-sound', kind: mob.kind });
  }

  const target: Targeting = {
    dx: ctx.playerPos.x - mob.pos.x,
    dz: ctx.playerPos.z - mob.pos.z,
    dy: ctx.playerPos.y - mob.pos.y,
    dist: 0,
  };
  const targeting: Targeting = { ...target, dist: Math.hypot(target.dx, target.dz) };

  let speed: number;
  if (mob.hostile) speed = hostileSpeed(mob, dt, ctx, targeting, events, wanderSpeed);
  else if (mob.state === 'flee') speed = fleeSpeed(mob, dt, ctx);
  else speed = wanderSpeed(mob, dt, ctx);

  speed = avoidCliff(mob, ctx, speed);
  mob.turn(dt, mob.state === 'chase' || mob.state === 'attack' ? TURN_RATE_HOSTILE : TURN_RATE_CALM);

  if (mob.def.hops && speed > 0 && mob.hopDue(dt)) {
    mob.body.jump(1);
    mob.resetHopTimer(ctx.rng.range(0.35, 0.7));
  }
  const wish: Vec3 = { x: -Math.sin(mob.yaw) * speed, y: 0, z: -Math.cos(mob.yaw) * speed };
  const liquidSurfaceY = liquidSurfaceYAt(mob, ctx);
  const result = mob.body.step(dt, wish, ctx.isSolid, liquidSurfaceY);

  if (result.hitWall && liquidSurfaceY !== null && speed > 0) {
    // Shore climb: pop up onto the bank instead of bobbing against it.
    mob.body.vel.y = Math.max(mob.body.vel.y, SWIM.mobExitJumpSpeed);
  } else if (result.hitWall && mob.body.onGround && speed > 0) {
    if (mob.state === 'chase') mob.body.jump(1);
    else if (mob.state === 'wander' || mob.state === 'flee') {
      const targetYaw = wrapAngle(mob.steerYaw + ctx.rng.range(1.2, 2.4) * (ctx.rng.chance(0.5) ? 1 : -1));
      mob.dispatch({ type: 'steer', targetYaw, minTimer: 0 });
      mob.steerToward(targetYaw);
    }
  }
}

/** Gentle pairwise separation so mobs don't stack into one voxel. */
export function separateMobs(mobs: readonly Mob[]): void {
  for (let i = 0; i < mobs.length; i++) {
    for (let j = i + 1; j < mobs.length; j++) {
      const first = mobs[i];
      const second = mobs[j];
      if (!first || !second) continue;
      const dx = second.pos.x - first.pos.x;
      const dz = second.pos.z - first.pos.z;
      const distSq = dx * dx + dz * dz;
      const minDist = (first.def.width + second.def.width) / 2 + 0.1;
      if (distSq > 0.0001 && distSq < minDist * minDist && Math.abs(first.pos.y - second.pos.y) < 1.5) {
        const dist = Math.sqrt(distSq);
        const push = ((minDist - dist) / dist) * 0.5;
        first.pos.x -= dx * push;
        first.pos.z -= dz * push;
        second.pos.x += dx * push;
        second.pos.z += dz * push;
      }
    }
  }
}
