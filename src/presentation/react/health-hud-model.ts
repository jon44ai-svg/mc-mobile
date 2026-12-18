import { REGEN_HUNGER_MIN, type RegenState } from '../../domain/vitals';

/** Pure formatting/derivation for the health HUD (unit-tested, no DOM). */

/** 13 → '13', 12.5 → '12.5', 12.44 → '12.4' (armor chip damage is fractional). */
export function formatVital(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Damage amount implied by a health change between HUD snapshots, or
 * null for heals/respawn/mount. A drop to 0 counts (death flash).
 */
export function damageDrop(previous: number | null, next: number): number | null {
  if (previous === null || !Number.isFinite(previous) || !Number.isFinite(next)) return null;
  return next < previous ? previous - next : null;
}

/** One-line explanation of the regen state; empty when nothing to teach. */
export function regenHintText(state: RegenState): string {
  switch (state) {
    case 'starving':
      return 'Starving — eat now!';
    case 'blocked-by-hunger':
      return `Eat to regenerate (hunger ${REGEN_HUNGER_MIN}+)`;
    case 'regenerating':
      return 'Regenerating…';
    default:
      return '';
  }
}
