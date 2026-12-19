/**
 * Health-display tuning shared by domain display rules, the HUD builder
 * and the React health HUD. Gameplay numbers (max health, regen hunger
 * threshold) stay in domain/vitals/rules; these are presentation only.
 */

/** At or below this health (and alive) hearts pulse + vignette shows. */
export const LOW_HEALTH_THRESHOLD = 6;
/** Damage vignette/flash lifetime after a landed hit. */
export const DAMAGE_FLASH_MS = 500;
/** A mob health bar stays up this long after the mob last took damage. */
export const MOB_HEALTH_BAR_VISIBLE_MS = 4000;
/** Floating damage number lifetime on a mob bar. */
export const MOB_DAMAGE_NUMBER_MS = 1150;
/** Cap on simultaneous mob bars (nearest first) to bound HUD clutter. */
export const MOB_HEALTH_BAR_MAX = 6;
/** Hearts/hunger/armor pips per row; each pip is 2 points (half = 1). */
export const VITAL_PIP_COUNT = 10;
