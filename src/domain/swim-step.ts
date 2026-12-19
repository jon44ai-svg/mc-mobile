import { SWIM } from '../config/swim';
import type { MoveOptions, PlayerConfig } from './player';
import type { PlayerState } from './player-update';
import { approachVelocity, submergedFraction, swimTargetVerticalVelocity } from './swim';

/** Per-substep swim movement: buoyancy vertical + dragged horizontal. */

export type MoveAxisFn = (axis: 'x' | 'y' | 'z', deltaBlocks: number) => boolean;

export interface StepContext {
  readonly state: PlayerState;
  readonly config: PlayerConfig;
  readonly moveAxis: MoveAxisFn;
  readonly options: MoveOptions;
  readonly jumpHeld: boolean;
  readonly forward: number;
  readonly speed: number;
  readonly wishVelocityX: number;
  readonly wishVelocityZ: number;
}

export function swimVerticalStep(ctx: StepContext, substepSeconds: number): void {
  const { state, options } = ctx;
  const swim = state.swim;
  swim.bobPhaseRadians += substepSeconds * SWIM.bobRadiansPerSecond;
  const surfaceY = options.liquidSurfaceY ?? null;
  const fraction = surfaceY === null ? null : submergedFraction(state.pos.y, ctx.config.height, surfaceY);
  let target = swimTargetVerticalVelocity({
    jumpHeld: ctx.jumpHeld,
    downHeld: options.downHeld ?? false,
    headInLiquid: options.headInLiquid ?? false,
    fraction,
    forward: ctx.forward,
    pitchRadians: state.pitchRadians,
    bobPhaseRadians: swim.bobPhaseRadians,
  });
  // Exit-assist pop stays buoyant briefly so the body clears the bank.
  if (swim.exitJumpCooldownSeconds > 0) target = Math.max(target, SWIM.exitJumpSpeed * SWIM.exitPopSustainFraction);
  const plunging = state.vel.y < target - SWIM.plungeSpeedMargin;
  const rate = SWIM.verticalDragRate + (plunging ? SWIM.plungeDragRate : 0);
  state.vel.y = approachVelocity(state.vel.y, target, rate, substepSeconds);
  state.onGround = false;
  ctx.moveAxis('y', state.vel.y * substepSeconds);
  state.onGround = false;
  state.lastLandingImpact = 0;
}

const DEFAULT_GROUND_ACCEL_RATE_PER_SECOND = 14;
const DEFAULT_AIR_ACCEL_RATE_PER_SECOND = 3;

/**
 * Horizontal move. Velocity approaches the wish velocity instead of
 * snapping to it, so joystick direction changes and start/stop arc
 * over ~0.1s instead of jerking. Ground rate is high (responsive,
 * stops in ~0.25s); air rate is low (momentum preserved, gentle
 * steering). Flying stays instant; liquid keeps its swim drag.
 */
function horizontalAccelRatePerSecond(ctx: StepContext): number {
  if (ctx.options.inLiquid === true) return SWIM.horizontalDragRate;
  if (ctx.state.onGround || ctx.options.climbing === true) {
    return ctx.config.groundAccelRatePerSecond ?? DEFAULT_GROUND_ACCEL_RATE_PER_SECOND;
  }
  return ctx.config.airAccelRatePerSecond ?? DEFAULT_AIR_ACCEL_RATE_PER_SECOND;
}

export function horizontalStep(ctx: StepContext, substepSeconds: number): void {
  const swim = ctx.state.swim;
  if (ctx.options.fly) {
    swim.horizontalVelocity.x = ctx.wishVelocityX;
    swim.horizontalVelocity.z = ctx.wishVelocityZ;
  } else {
    const ratePerSecond = horizontalAccelRatePerSecond(ctx);
    swim.horizontalVelocity.x = approachVelocity(
      swim.horizontalVelocity.x,
      ctx.wishVelocityX,
      ratePerSecond,
      substepSeconds,
    );
    swim.horizontalVelocity.z = approachVelocity(
      swim.horizontalVelocity.z,
      ctx.wishVelocityZ,
      ratePerSecond,
      substepSeconds,
    );
  }
  ctx.state.vel.x = swim.horizontalVelocity.x;
  ctx.state.vel.z = swim.horizontalVelocity.z;
  const blockedX = !ctx.moveAxis('x', swim.horizontalVelocity.x * substepSeconds);
  const blockedZ = !ctx.moveAxis('z', swim.horizontalVelocity.z * substepSeconds);
  // Shore exit assist: swimming into a bank while holding jump pops
  // the body up onto it (auto-step needs onGround, false in water).
  const wantsExit = ctx.options.inLiquid && !ctx.options.fly && ctx.jumpHeld && (blockedX || blockedZ);
  if (wantsExit && swim.exitJumpCooldownSeconds <= 0 && ctx.state.vel.y > -1) {
    ctx.state.vel.y = Math.max(ctx.state.vel.y, SWIM.exitJumpSpeed);
    swim.exitJumpCooldownSeconds = SWIM.exitJumpCooldownSeconds;
  }
}
