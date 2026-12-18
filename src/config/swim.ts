/**
 * Swimming tunables (Jo, 2026-12-19: "swimming details aren't detailed
 * enough"). Every swim constant lives here; domain/swim.ts and the mob
 * body read these names instead of restating literals. Speeds are
 * blocks/second, rates are per-second exponential approach rates.
 */
export const SWIM = Object.freeze({
  /** Horizontal swim speed; CONFIG.player.swimSpeed overrides when set. */
  speedBlocksPerSecond: 3.2,
  /** Sprint-swim multiplier on top of swim speed (forward + sprint). */
  sprintMultiplier: 1.55,
  /** Horizontal velocity approach rate in water: low = drifty drag. */
  horizontalDragRate: 3.2,
  /** Vertical velocity approach rate toward the buoyancy target. */
  verticalDragRate: 4.5,
  /** Extra vertical drag while plunging fast (entry momentum dies off). */
  plungeDragRate: 1.6,
  /** Idle rise speed fully submerged: bodies float up, never sink. */
  buoyantRiseSpeed: 1.1,
  /** Hold jump (touch Jump / Space) to rise toward the surface. */
  riseSpeed: 3.4,
  /** Hold descend (touch Descend / Shift) to dive. */
  diveSpeed: 3.2,
  /**
   * Fraction of body height submerged at floating equilibrium when the
   * liquid surface height is known: 0.82 of 1.8 blocks leaves the eye
   * (1.62) just above water.
   */
  equilibriumSubmergedFraction: 0.82,
  /** Spring rate pulling submerged fraction toward equilibrium. */
  buoyancySpringRate: 2.6,
  /** Multiplier turning fraction error into a target vertical speed. */
  buoyancySpringGain: 2,
  /** Fraction band around equilibrium where bobbing applies. */
  bobBandFraction: 0.25,
  /** Fall speed beyond the target that counts as plunging (extra drag). */
  plungeSpeedMargin: 3,
  /** Fraction of exit-jump speed sustained as buoyancy during cooldown. */
  exitPopSustainFraction: 0.75,
  /** Surface hop strength (x buoyant rise) holding jump, no surface Y known. */
  surfaceHopFraction: 0.5,
  /** Minimum splash intensity once the speed threshold is crossed. */
  splashMinIntensity: 0.15,
  /** Surface bobbing: vertical speed amplitude and oscillation rate. */
  bobAmplitudeBlocksPerSecond: 0.32,
  bobRadiansPerSecond: 2.4,
  /** Looking up/down while swimming forward adds this much vertical speed. */
  lookSteerSpeed: 1.6,
  /** Upward pop when swimming into a shore while holding jump. */
  exitJumpSpeed: 5.6,
  /** Minimum seconds between exit-assist pops. */
  exitJumpCooldownSeconds: 0.45,
  /** Air capacity; matches the pre-existing 12s drowning delay. */
  airCapacitySeconds: 12,
  /** Air refill multiplier with head above water (fast, near-instant). */
  airRefillMultiplier: 6,
  /** Bubbles shown on the air HUD at full air. */
  airBubbleCount: 10,
  /** Drowning damage per tick once air is empty, and tick cadence. */
  drownDamage: 1,
  drownIntervalSeconds: 2,
  /** Entry/exit splash: minimum vertical speed that makes a splash. */
  splashMinSpeed: 1.6,
  /** Vertical speed that maps to a full-intensity splash. */
  splashFullSpeed: 9,
  /** Particle counts for a full-intensity entry / exit splash. */
  splashEntryParticles: 26,
  splashExitParticles: 14,
  /** Underwater tint/fog factor smoothing rate (0 = air, 1 = submerged). */
  underwaterFactorRate: 7,
  /** DOM tint overlay: rgb + max alpha at full submersion. */
  underwaterTintRgb: '18, 58, 110',
  underwaterTintMaxAlpha: 0.42,
  /** Renderer fog hook values for the coordinator (sky/world-renderer). */
  underwaterFogNearBlocks: 0.5,
  underwaterFogFarBlocks: 14,
  underwaterFogColor: 0x14406e,
  /** Mobs: equilibrium submerged fraction, drag, shore-climb pop. */
  mobEquilibriumSubmergedFraction: 0.55,
  mobHorizontalDragMultiplier: 0.55,
  mobBobAmplitudeBlocksPerSecond: 0.18,
  mobBobRadiansPerSecond: 2.0,
  mobExitJumpSpeed: 5.2,
});
