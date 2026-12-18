import { CLIMB_SPEED, climbVelocity } from './climb';
import type { Vec2, Vec3 } from './contracts';
import type { MoveOptions, PlayerConfig } from './player';

export interface PlayerState {
  readonly pos: Vec3;
  readonly vel: Vec3;
  readonly yawRadians: number;
  onGround: boolean;
  lastLandingImpact: number;
  distanceTravelled: number;
}

export type MoveAxisFn = (axis: 'x' | 'y' | 'z', deltaBlocks: number) => boolean;

const MAX_FRAME_SECONDS = 0.05;
const SUBSTEP_SECONDS = 0.0167;
const DEFAULT_FLY_SPEED = 10;
const DEFAULT_SWIM_SPEED = 3.2;
const DEFAULT_SPRINT_MULTIPLIER = 1.65;
const DEFAULT_TERMINAL_VELOCITY = -32;

function horizontalSpeedBlocksPerSecond(config: PlayerConfig, options: MoveOptions): number {
  if (options.fly) return config.flySpeed ?? DEFAULT_FLY_SPEED;
  if (options.inLiquid) return config.swimSpeed ?? DEFAULT_SWIM_SPEED;
  if (options.climbing) return config.speed * 0.7;
  return config.speed * (options.sprint ? (config.sprintMultiplier ?? DEFAULT_SPRINT_MULTIPLIER) : 1);
}

function verticalStep(
  state: PlayerState,
  config: PlayerConfig,
  moveAxis: MoveAxisFn,
  options: MoveOptions,
  jumpHeld: boolean,
  forward: number,
  speed: number,
  substepSeconds: number,
): void {
  if (options.fly) {
    state.vel.y = (jumpHeld ? speed * 0.85 : 0) - (options.downHeld ? speed * 0.85 : 0);
    state.onGround = false;
    moveAxis('y', state.vel.y * substepSeconds);
    state.onGround = false;
    state.lastLandingImpact = 0;
  } else if (options.climbing) {
    state.vel.y = climbVelocity(
      { jump: jumpHeld, down: options.downHeld ?? false, forward: forward },
      config.climbSpeed ?? CLIMB_SPEED,
    );
    state.onGround = false;
    moveAxis('y', state.vel.y * substepSeconds);
    state.lastLandingImpact = 0;
  } else if (options.inLiquid) {
    const targetVelocity = jumpHeld ? 3.4 : options.downHeld ? -3.2 : -0.6;
    state.vel.y += (targetVelocity - state.vel.y) * Math.min(1, substepSeconds * 7);
    state.onGround = false;
    moveAxis('y', state.vel.y * substepSeconds);
    state.onGround = false;
    state.lastLandingImpact = 0;
  } else {
    if (jumpHeld && state.onGround) {
      state.vel.y = config.jump;
      state.onGround = false;
    }
    state.vel.y = Math.max(
      state.vel.y - config.gravity * substepSeconds,
      config.terminalVelocity ?? DEFAULT_TERMINAL_VELOCITY,
    );
    state.onGround = false;
    moveAxis('y', state.vel.y * substepSeconds);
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
  const steps = Math.max(1, Math.ceil(dt / SUBSTEP_SECONDS));
  const substepSeconds = dt / steps;
  let forward = move.z;
  let right = move.x;
  const length = Math.hypot(forward, right);
  if (length > 1) {
    forward /= length;
    right /= length;
  }
  forward = forward;
  const speed = horizontalSpeedBlocksPerSecond(config, options);
  const sinYaw = Math.sin(state.yawRadians);
  const cosYaw = Math.cos(state.yawRadians);
  const velocityX = (forward * -sinYaw + right * cosYaw) * speed;
  const velocityZ = (forward * -cosYaw + right * -sinYaw) * speed;
  const beforeX = state.pos.x;
  const beforeZ = state.pos.z;
  for (let i = 0; i < steps; i++) {
    verticalStep(state, config, moveAxis, options, jumpHeld, forward, speed, substepSeconds);
    moveAxis('x', velocityX * substepSeconds);
    moveAxis('z', velocityZ * substepSeconds);
  }
  state.distanceTravelled += Math.hypot(state.pos.x - beforeX, state.pos.z - beforeZ);
}
