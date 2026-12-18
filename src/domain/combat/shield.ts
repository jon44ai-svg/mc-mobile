import type { Vec3 } from '../contracts';
import type { ItemStack } from '../inventory';

export const SHIELD_AXE_DISABLE_SECONDS = 5;

export interface ShieldBlockInput {
  /** Incoming damage before shield/armor. */
  readonly amount: number;
  /** Is the defender actively holding block? */
  readonly blocking: boolean;
  /** The shield stack in hand/offhand, or null. */
  readonly shield: ItemStack | null;
  readonly defenderPos: Vec3;
  /** Defender facing; horizontal projection is used. See facingFromYaw. */
  readonly defenderFacing: Vec3;
  readonly attackerPos: Vec3;
  /** Seconds of shield-disable cooldown remaining (0/undefined = ready). */
  readonly cooldownRemaining?: number;
  /** Attacker's tool kind ('axe' disables the shield after the block). */
  readonly attackerTool?: string;
}

export interface ShieldBlockDecision {
  readonly blocked: boolean;
  /** Damage that gets through to armor/vitals. */
  readonly damage: number;
  /** Durability to deduct from the shield via damageTool (0 if not blocked). */
  readonly shieldDurabilityCost: number;
  /** Shield-disable cooldown to start (axe hits), else 0. */
  readonly cooldownSeconds: number;
  readonly reason: 'blocked' | 'not-blocking' | 'no-shield' | 'on-cooldown' | 'behind' | 'no-damage';
}

/** Horizontal facing vector for a yaw (forward = (-sin yaw, -cos yaw)). */
export function facingFromYaw(yaw: number): Vec3 {
  return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
}

/**
 * Decide whether a raised shield negates an incoming hit. The attacker must
 * be in the defender's front hemisphere (facing · to-attacker > 0); a blocked
 * hit deals no damage and costs the shield ceil(amount) durability (min 1).
 * An axe hit is still blocked but disables the shield afterwards.
 */
export function resolveShieldBlock(input: ShieldBlockInput): ShieldBlockDecision {
  const amount = Number.isFinite(input.amount) ? Math.max(0, input.amount) : 0;
  const pass = (reason: ShieldBlockDecision['reason']): ShieldBlockDecision => ({
    blocked: false,
    damage: amount,
    shieldDurabilityCost: 0,
    cooldownSeconds: 0,
    reason,
  });
  if (amount <= 0) return pass('no-damage');
  if (!input.blocking) return pass('not-blocking');
  if (
    !input.shield ||
    input.shield.itemId !== 'shield' ||
    !Number.isInteger(input.shield.count) ||
    input.shield.count < 1
  )
    return pass('no-shield');
  if (
    input.shield.durability !== undefined &&
    (!Number.isFinite(input.shield.durability) || input.shield.durability <= 0)
  )
    return pass('no-shield');
  if (Number.isFinite(input.cooldownRemaining) && (input.cooldownRemaining ?? 0) > 0) return pass('on-cooldown');

  const fx = input.defenderFacing.x;
  const fz = input.defenderFacing.z;
  const fLen = Math.hypot(fx, fz);
  const dx = input.attackerPos.x - input.defenderPos.x;
  const dz = input.attackerPos.z - input.defenderPos.z;
  const dLen = Math.hypot(dx, dz);
  // Point-blank / degenerate facing: treat as in front (the attacker is on
  // top of the defender; there is no "behind" to exploit).
  const dot = fLen < 1e-6 || dLen < 1e-6 ? 1 : (fx * dx + fz * dz) / (fLen * dLen);
  if (dot <= 0) return pass('behind');

  return {
    blocked: true,
    damage: 0,
    shieldDurabilityCost: Math.max(1, Math.ceil(amount)),
    cooldownSeconds: input.attackerTool === 'axe' ? SHIELD_AXE_DISABLE_SECONDS : 0,
    reason: 'blocked',
  };
}
