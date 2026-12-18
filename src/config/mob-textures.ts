/**
 * Procedural mob-texture tuning. Every mob part gets its own six
 * faces (front/sides/top/bottom painted distinctly) in a dedicated
 * mob atlas, separate from the block atlas so the two never contend.
 */
export const MOB_TEXTURE_CONFIG = Object.freeze({
  /** Pixels per part face; 32 keeps eyes/snouts readable at distance. */
  facePx: 32,
  /** Edge-replicated padding around each face tile (bleed guard). */
  padPx: 2,
  /** Default per-pixel brightness noise amplitude (fraction). */
  noiseAmount: 0.07,
  /** Health-bar anchor height above the mob's domain height. */
  healthAnchorLift: 0.35,
});
