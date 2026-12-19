import { SWIM } from '../config/swim';
import { CLIMB_SPEED, climbVelocity } from './climb';
import type { Vec2, Vec3 } from './contracts';
import type { MoveOptions, PlayerConfig } from './player';
import { noteLiquidTransition, tickUnderwaterFactor, type SwimState } from './swim';
import { tickAir } from './swim-air';
import { horizontalStep, swimVerticalStep, type MoveAxisFn, type StepContext } from './swim-step';

export interface PlayerState {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly yawRadians: number;
  readonly pitchRadians: number;
  readonly swim: SwimState;
  onGround: boolean;
  lastLandingImpact: number;
  distanceTravelled: number;
}

export type { MoveAxisFn } from './swim-step';

const MAX_FRAME_SECONDS = 0.05;
const SUBSTEP_SECONDS = 0.0167;
const DEFAULT_FLY_SPEED = 10;
const DEFAULT_SPRINT_MULTIPLIER = 1.65;
const DEFAULT_TERMINAL_VELOCITY = -32;

function horizontalSpeedBlocksPerSecond(config: PlayerConfig, options: MoveOptions, forward: number): number {
  if (options.fly) return config.flySpeed ?? DEFAULT_FLY_SPEED;
  if (options.inLiquid) {
    const swimSpeed = config.swimSpeed ?? SWIM.speedBlocksPerSecond;
    return options.sprint && forward > 0.1 ? swimSpeed * SWIM.sprintMultiplier : swimSpeed;
  }
  if (options.climbing) return config.speed * 0.7;
  return config.speed * (options.sprint ? (config.sprintMultiplier ?? DEFAULT_SPRINT_MULTIPLIER) : 1);
}

function verticalStep(ctx: StepContext, substepSeconds: number): void {
  const { state, config, options } = ctx;
  if (options.fly) {
    state.vel.y = (ctx.jumpHeld ? ctx.speed * 0.85 : 0) - (options.downHeld ? ctx.speed * 0.85 : 0);
    state.onGround = false;
    ctx.moveAxis('y', state.vel.y * substepSeconds);
    state.onGround = false;
    state.lastLandingImpact = 0;
  } else if (options.climbing) {
    state.vel.y = climbVelocity(
      { jump: ctx.jumpHeld, down: options.downHeld ?? false, forward: ctx.forward },
      config.climbSpeed ?? CLIMB_SPEED,
    );
    state.onGround = false;
    ctx.moveAxis('y', state.vel.y * substepSeconds);
    state.lastLandingImpact = 0;
  } else if (options.inLiquid) {
    swimVerticalStep(ctx, substepSeconds);
  } else {
    if (ctx.jumpHeld && state.onGround) {
      state.vel.y = config.jump;
      state.onGround = false;
    }
    state.vel.y = Math.max(
      state.vel.y - config.gravity * substepSeconds,
      config.terminalVelocity ?? DEFAULT_TERMINAL_VELOCITY,
    );
    state.onGround = false;
    ctx.moveAxis('y', state.vel.y * substepSeconds);
  }
}

export function updatePlayer(
  state: PlayerState,
  config: PlayerConfig,
  moveAxis: MoveAxisFn,
  dtSeconds: number,
  move: Vec2,
  jumpHeld: boolean,
  options: MoveOptions,
): void {
  if (!Number.isFinite(dtSeconds) || !Number.isFinite(move.x) || !Number.isFinite(move.z)) {
    state.lastLandingImpact = 0;
    return;
  }
  const dt = Math.max(0, Math.min(dtSeconds, MAX_FRAME_SECONDS));
  if (dt === 0) return;
  state.lastLandingImpact = 0;
  const swimming = (options.inLiquid ?? false) && !options.fly;
  noteLiquidTransition(state.swim, swimming, state.vel.y);
  state.swim.headInLiquid = options.headInLiquid ?? false;
  tickAir(state.swim, dt, state.swim.headInLiquid, options.takesDamage ?? true);
  tickUnderwaterFactor(state.swim, dt, state.swim.headInLiquid);
  state.swim.exitJumpCooldownSeconds = Math.max(0, state.swim.exitJumpCooldownSeconds - dt);
  const steps = Math.max(1, Math.ceil(dt / SUBSTEP_SECONDS));
  const substepSeconds = dt / steps;
  let forward = move.z;
  let right = move.x;
  const length = Math.hypot(forward, right);
  if (length > 1) {
    forward /= length;
    right /= length;
  }
  const speed = horizontalSpeedBlocksPerSecond(config, options, forward);
  const sinYaw = Math.sin(state.yawRadians);
  const cosYaw = Math.cos(state.yawRadians);
  const ctx: StepContext = {
    state,
    config,
    moveAxis,
    options,
    jumpHeld,
    forward,
    speed,
    wishVelocityX: (forward * -sinYaw + right * cosYaw) * speed,
    wishVelocityZ: (forward * -cosYaw + right * -sinYaw) * speed,
  };
  const beforeX = state.pos.x;
  const beforeZ = state.pos.z;
  for (let i = 0; i < steps; i++) {
    verticalStep(ctx, substepSeconds);
    horizontalStep(ctx, substepSeconds);
  }
  state.distanceTravelled += Math.hypot(state.pos.x - beforeX, state.pos.z - beforeZ);
}
