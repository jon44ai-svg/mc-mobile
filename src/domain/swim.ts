import { SWIM } from '../config/swim';

/**
 * Swimming state + pure rules (buoyancy, bobbing, air, splashes).
 * Player physics (player-update.ts) owns movement; this module owns
 * what the water does to a body. All tunables live in config/swim.ts.
 */

export interface SplashEvent {
  readonly kind: 'enter' | 'exit';
  /** 0..1, from vertical speed at the surface crossing. */
  readonly intensity: number;
  /** Monotonic counter so pollers can spot a new splash. */
  readonly sequence: number;
}

export interface SwimState {
  inLiquid: boolean;
  headInLiquid: boolean;
  airSeconds: number;
  drownTimerSeconds: number;
  /** Drowning damage accrued, waiting for the application to apply. */
  pendingDrownDamage: number;
  /** Smoothed 0..1 submersion for tint/fog/audio hooks. */
  underwaterFactor: number;
  bobPhaseRadians: number;
  /** Dragged horizontal swim velocity (blocks/second). */
  readonly horizontalVelocity: { x: number; z: number };
  exitJumpCooldownSeconds: number;
  lastSplash: SplashEvent | null;
}

export function createSwimState(): SwimState {
  return {
    inLiquid: false,
    headInLiquid: false,
    airSeconds: SWIM.airCapacitySeconds,
    drownTimerSeconds: 0,
    pendingDrownDamage: 0,
    underwaterFactor: 0,
    bobPhaseRadians: 0,
    horizontalVelocity: { x: 0, z: 0 },
    exitJumpCooldownSeconds: 0,
    lastSplash: null,
  };
}

export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** Record a surface crossing; slow entries/exits stay silent. */
export function noteLiquidTransition(state: SwimState, inLiquid: boolean, verticalSpeed: number): void {
  if (inLiquid === state.inLiquid) return;
  state.inLiquid = inLiquid;
  const speed = Math.abs(verticalSpeed);
  if (speed < SWIM.splashMinSpeed) return;
  const intensity = clamp01((speed - SWIM.splashMinSpeed) / (SWIM.splashFullSpeed - SWIM.splashMinSpeed));
  state.lastSplash = {
    kind: inLiquid ? 'enter' : 'exit',
    intensity: Math.max(SWIM.splashMinIntensity, intensity),
    sequence: (state.lastSplash === null ? 0 : state.lastSplash.sequence) + 1,
  };
}

export function splashParticleCount(splash: SplashEvent): number {
  const full = splash.kind === 'enter' ? SWIM.splashEntryParticles : SWIM.splashExitParticles;
  return Math.max(3, Math.round(full * splash.intensity));
}

/** Fraction of body height below the liquid surface, 0..1. */
export function submergedFraction(posY: number, heightBlocks: number, surfaceY: number): number {
  return clamp01((surfaceY - posY) / heightBlocks);
}

export interface SwimIntent {
  readonly jumpHeld: boolean;
  readonly downHeld: boolean;
  readonly headInLiquid: boolean;
  /** Null when the caller only knows in/out of liquid, not surface Y. */
  readonly fraction: number | null;
  /** Forward input -1..1 and look pitch (positive = looking up). */
  readonly forward: number;
  readonly pitchRadians: number;
  readonly bobPhaseRadians: number;
}

function bobVelocity(phaseRadians: number): number {
  return Math.sin(phaseRadians) * SWIM.bobAmplitudeBlocksPerSecond;
}

/**
 * Vertical velocity the water pulls the body toward: buoyancy spring
 * to the floating equilibrium (or idle rise when fully submerged),
 * plus surface bobbing; jump/descend override toward rise/dive, with
 * jump fading out near the surface so holding it bobs instead of
 * launching out of open water.
 */
export function swimTargetVerticalVelocity(intent: SwimIntent): number {
  if (intent.downHeld && !intent.jumpHeld) return -SWIM.diveSpeed;
  const bob = bobVelocity(intent.bobPhaseRadians);
  if (intent.fraction === null) {
    if (intent.jumpHeld)
      return intent.headInLiquid ? SWIM.riseSpeed : bob + SWIM.buoyantRiseSpeed * SWIM.surfaceHopFraction;
    return intent.headInLiquid ? SWIM.buoyantRiseSpeed + lookSteer(intent) : bob;
  }
  const equilibriumError = intent.fraction - SWIM.equilibriumSubmergedFraction;
  const spring = equilibriumError * SWIM.buoyancySpringRate * SWIM.buoyancySpringGain;
  const nearSurface = Math.abs(equilibriumError) < SWIM.bobBandFraction;
  let target = spring + (nearSurface ? bob : 0);
  if (intent.jumpHeld) target += SWIM.riseSpeed * clamp01(intent.fraction);
  else if (intent.headInLiquid) target = Math.max(target, SWIM.buoyantRiseSpeed) + lookSteer(intent);
  return target;
}

function lookSteer(intent: SwimIntent): number {
  return Math.sin(intent.pitchRadians) * intent.forward * SWIM.lookSteerSpeed;
}

/** Exponential approach: the drag model for both swim axes. */
export function approachVelocity(current: number, target: number, ratePerSecond: number, dtSeconds: number): number {
  return current + (target - current) * (1 - Math.exp(-ratePerSecond * dtSeconds));
}

export function tickUnderwaterFactor(state: SwimState, dtSeconds: number, headInLiquid: boolean): void {
  const target = headInLiquid ? 1 : 0;
  state.underwaterFactor = approachVelocity(state.underwaterFactor, target, SWIM.underwaterFactorRate, dtSeconds);
  if (Math.abs(state.underwaterFactor - target) < 0.001) state.underwaterFactor = target;
}
