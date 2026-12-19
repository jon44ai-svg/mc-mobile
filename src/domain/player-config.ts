/** Player tuning + per-frame movement options (see player.ts). */

export interface PlayerConfig {
  readonly width: number;
  readonly height: number;
  readonly eye: number;
  readonly speed: number;
  readonly jump: number;
  readonly gravity: number;
  readonly sprintMultiplier?: number;
  readonly flySpeed?: number;
  readonly swimSpeed?: number;
  readonly terminalVelocity?: number;
  readonly stepHeight?: number;
  readonly climbSpeed?: number;
  /** Camera-eye ease time after auto-step (step-smoothing.ts). */
  readonly stepEyeSmoothSeconds?: number;
  /** Eye descent cap while walking down a 1-block drop. */
  readonly stepDownMaxDescentBlocksPerSecond?: number;
  /** Horizontal velocity approach rate on the ground (per second). */
  readonly groundAccelRatePerSecond?: number;
  /** Horizontal velocity approach rate airborne (per second). */
  readonly airAccelRatePerSecond?: number;
}

export interface MoveOptions {
  readonly sprint?: boolean;
  readonly fly?: boolean;
  readonly downHeld?: boolean;
  readonly inLiquid?: boolean;
  readonly headInLiquid?: boolean;
  /** Y of the liquid surface above the feet; enables true buoyancy. */
  readonly liquidSurfaceY?: number | null;
  /** False in creative: air never drains, no drowning. Default true. */
  readonly takesDamage?: boolean;
  readonly climbing?: boolean;
}
