/** Default ladder climb/descent speed in blocks per second. */
export const CLIMB_SPEED = 3.2;

export interface ClimbIntent {
  readonly jump?: boolean;
  readonly down?: boolean;
  readonly forward?: boolean | number;
}

/** Ladder vertical velocity: jump+down cancel, forward climbs at 80%, idle hangs. */
export function climbVelocity(intent: ClimbIntent, speedBlocksPerSecond: number = CLIMB_SPEED): number {
  const climb = Number.isFinite(speedBlocksPerSecond) && speedBlocksPerSecond > 0 ? speedBlocksPerSecond : CLIMB_SPEED;
  if (intent.jump && intent.down) return 0;
  if (intent.jump) return climb;
  if (intent.down) return -climb;
  const forward = typeof intent.forward === 'number' ? intent.forward : intent.forward ? 1 : 0;
  return forward > 0.3 ? climb * 0.8 : 0;
}
