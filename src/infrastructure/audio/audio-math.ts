/** Pure audio math: gains, pitch, envelopes. No WebAudio, no DOM. */

/** Clamp to [0, 1]; NaN (e.g. a corrupt settings value) becomes 0. */
export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Perceptual volume curve: slider position -> linear gain. Squaring keeps
 * the low end of the slider usable instead of everything sounding loud.
 */
export function volumeToGain(volume: number): number {
  const v = clamp01(volume);
  return v * v;
}

export interface BusGains {
  readonly master: number;
  readonly sfx: number;
  readonly music: number;
}

/** Master headroom so sfx + music + ambience stacking rarely clips. */
export const MASTER_HEADROOM = 0.9;

/** Map the `IAudioPort.setVolumes` triple to bus gains. Mute zeroes master only. */
export function computeBusGains(sfx: number, music: number, muted: boolean): BusGains {
  return {
    master: muted ? 0 : MASTER_HEADROOM,
    sfx: volumeToGain(sfx),
    music: volumeToGain(music),
  };
}

/** MIDI note number -> frequency in Hz (A4 = 69 = 440 Hz). */
export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/**
 * Pitch/gain jitter multiplier in [1 - amount, 1 + amount] from a [0, 1)
 * random source, so rapid repeats do not machine-gun identically.
 */
export function jitterFactor(randomValue: number, amount: number): number {
  const r = clamp01(randomValue);
  return 1 + (r * 2 - 1) * clamp(amount, 0, 0.9);
}

/**
 * Attack/decay envelope shape as a pure function: linear attack to `peak`,
 * then exponential decay reaching ~0 at `attack + decay`. The engine renders
 * the same shape with AudioParam ramps; tests pin the math here.
 */
export function envelopeGainAt(elapsed: number, attack: number, decay: number, peak: number): number {
  if (elapsed <= 0 || peak <= 0) return 0;
  if (attack > 0 && elapsed < attack) return peak * (elapsed / attack);
  if (decay <= 0) return 0;
  const t = (elapsed - attack) / decay;
  if (t >= 1 - 1e-9) return 0;
  // Exponential fall to 0.1% of peak at t = 1, matching exponentialRamp floors.
  return peak * 0.001 ** t;
}

/** Physical payload values that map to intensity 1. */
export const LANDING_IMPACT_FULL_SCALE = 14;
export const HURT_AMOUNT_FULL_SCALE = 20;

/** Impact/amount payloads may be normalized or physical; squash both to [0, 1]. */
export function scaledIntensity(value: number, fullScale: number): number {
  if (Number.isNaN(value) || value <= 0) return 0;
  if (value <= 1) return value;
  return clamp01(value / fullScale);
}
