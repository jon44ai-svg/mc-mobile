/**
 * Pure audio recipes and math — no WebAudio, no DOM, fully unit-testable.
 *
 * Everything the procedural engine plays is data from this module plus tiny
 * synth functions in `procedural-audio.ts`: a shared white-noise buffer and
 * oscillators shaped by these recipes. Zero assets, zero network.
 */
import type { SoundMaterial } from '../../config/blocks';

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

/** One material's synth recipe: filtered noise burst + pitched thump + partials. */
export interface MaterialRecipe {
  readonly material: SoundMaterial;
  readonly noiseFilter: BiquadFilterType;
  /** Noise filter centre/cutoff in Hz; sweeps to `noiseSweepToHz` when set. */
  readonly noiseHz: number;
  readonly noiseSweepToHz: number | null;
  readonly noiseQ: number;
  readonly noiseGain: number;
  /** Noise burst decay in seconds (break variant; other actions scale it). */
  readonly noiseDecay: number;
  /** Staggered noise bursts (dirt crumbles twice). */
  readonly bursts: number;
  readonly thumpType: OscillatorType;
  readonly thumpHz: number;
  readonly thumpEndHz: number;
  readonly thumpGain: number;
  readonly thumpDecay: number;
  /** Absolute sine partials in Hz (glass ping, water droplets); empty = none. */
  readonly partialsHz: readonly number[];
  readonly partialGain: number;
  readonly partialDecay: number;
}

function recipe(partial: Partial<MaterialRecipe> & Pick<MaterialRecipe, 'material'>): MaterialRecipe {
  return Object.freeze({
    noiseFilter: 'lowpass',
    noiseHz: 900,
    noiseSweepToHz: null,
    noiseQ: 0.7,
    noiseGain: 0.5,
    noiseDecay: 0.14,
    bursts: 1,
    thumpType: 'sine',
    thumpHz: 80,
    thumpEndHz: 50,
    thumpGain: 0.4,
    thumpDecay: 0.12,
    partialsHz: [],
    partialGain: 0,
    partialDecay: 0.2,
    ...partial,
  });
}

/**
 * Material -> synth recipe table (plan §8.3). Every `SoundMaterial` in the
 * block registry has exactly one entry; tests enforce coverage.
 */
export const MATERIAL_RECIPES: Readonly<Record<SoundMaterial, MaterialRecipe>> = Object.freeze({
  grass: recipe({
    material: 'grass',
    noiseHz: 900,
    noiseGain: 0.45,
    noiseDecay: 0.13,
    thumpHz: 70,
    thumpEndHz: 48,
    thumpGain: 0.35,
  }),
  dirt: recipe({
    material: 'dirt',
    noiseHz: 600,
    noiseGain: 0.5,
    noiseDecay: 0.11,
    bursts: 2,
    thumpHz: 64,
    thumpEndHz: 44,
    thumpGain: 0.4,
  }),
  stone: recipe({
    material: 'stone',
    noiseFilter: 'bandpass',
    noiseHz: 1800,
    noiseQ: 8,
    noiseGain: 0.55,
    noiseDecay: 0.08,
    thumpType: 'square',
    thumpHz: 320,
    thumpEndHz: 170,
    thumpGain: 0.12,
    thumpDecay: 0.05,
  }),
  wood: recipe({
    material: 'wood',
    noiseFilter: 'bandpass',
    noiseHz: 700,
    noiseQ: 2,
    noiseGain: 0.35,
    noiseDecay: 0.09,
    thumpType: 'triangle',
    thumpHz: 180,
    thumpEndHz: 90,
    thumpGain: 0.5,
    thumpDecay: 0.14,
  }),
  sand: recipe({
    material: 'sand',
    noiseFilter: 'highpass',
    noiseHz: 2000,
    noiseGain: 0.32,
    noiseDecay: 0.26,
    thumpHz: 90,
    thumpEndHz: 60,
    thumpGain: 0.14,
    thumpDecay: 0.1,
  }),
  glass: recipe({
    material: 'glass',
    noiseFilter: 'highpass',
    noiseHz: 3500,
    noiseGain: 0.3,
    noiseDecay: 0.22,
    thumpHz: 120,
    thumpEndHz: 90,
    thumpGain: 0.08,
    thumpDecay: 0.05,
    partialsHz: [2400, 3100, 4200],
    partialGain: 0.16,
    partialDecay: 0.35,
  }),
  leaves: recipe({
    material: 'leaves',
    noiseFilter: 'bandpass',
    noiseHz: 1400,
    noiseQ: 0.8,
    noiseGain: 0.4,
    noiseDecay: 0.19,
    thumpHz: 60,
    thumpEndHz: 45,
    thumpGain: 0.12,
    thumpDecay: 0.08,
  }),
  water: recipe({
    material: 'water',
    noiseFilter: 'bandpass',
    noiseHz: 400,
    noiseSweepToHz: 1200,
    noiseQ: 1.2,
    noiseGain: 0.45,
    noiseDecay: 0.36,
    thumpHz: 300,
    thumpEndHz: 520,
    thumpGain: 0.16,
    thumpDecay: 0.18,
    partialsHz: [880, 1320],
    partialGain: 0.05,
    partialDecay: 0.16,
  }),
  plant: recipe({
    material: 'plant',
    noiseFilter: 'bandpass',
    noiseHz: 1600,
    noiseQ: 1,
    noiseGain: 0.3,
    noiseDecay: 0.08,
    thumpHz: 110,
    thumpEndHz: 80,
    thumpGain: 0.1,
    thumpDecay: 0.06,
  }),
});

export const SOUND_MATERIALS: readonly SoundMaterial[] = Object.freeze(
  Object.keys(MATERIAL_RECIPES) as SoundMaterial[],
);

/** How a material recipe is re-voiced per action (plan §8.3 variants). */
export type MaterialAction = 'break' | 'place' | 'step';

export interface ActionScaling {
  readonly pitchMul: number;
  readonly gainMul: number;
  readonly decayMul: number;
  readonly filterMul: number;
}

export const ACTION_SCALING: Readonly<Record<MaterialAction, ActionScaling>> = Object.freeze({
  // Break is the reference voicing.
  break: Object.freeze({ pitchMul: 1, gainMul: 1, decayMul: 1, filterMul: 1 }),
  // Place: same family, shorter and lower — a "thock".
  place: Object.freeze({ pitchMul: 0.8, gainMul: 0.75, decayMul: 0.6, filterMul: 0.85 }),
  // Footstep: quiet, short scuff of the underfoot material.
  step: Object.freeze({ pitchMul: 0.9, gainMul: 0.22, decayMul: 0.45, filterMul: 0.9 }),
});

/**
 * Crack tick voicing from break progress in [0, 1]: rate-limiting lives in
 * the engine, but pitch and gain rise as the block nears breaking.
 */
export function crackScaling(progress: number): ActionScaling {
  const p = clamp01(progress);
  return {
    pitchMul: 1.15 + 0.55 * p,
    gainMul: 0.14 + 0.2 * p,
    decayMul: 0.3,
    filterMul: 1.2 + 0.6 * p,
  };
}

/** Minimum ms between identical sounds, keyed by sound family. */
export const RATE_LIMIT_MS: Readonly<Record<string, number>> = Object.freeze({
  'block-broken': 50,
  'block-placed': 50,
  'place-blocked': 600,
  'block-crack': 70,
  step: 170,
  jumped: 150,
  landed: 120,
  hurt: 180,
  died: 500,
  respawned: 300,
  'item-gained': 80,
  crafted: 120,
  'mob-sound': 350,
  'mob-spawned': 300,
  'mob-died': 200,
  'day-phase': 1000,
  objective: 300,
  'ui-click': 40,
  saved: 300,
  'save-failed': 1000,
});

export const DEFAULT_RATE_LIMIT_MS = 60;

/**
 * Identical-sound rate limiter. Pure and clock-injected: callers pass a
 * monotonic-ish ms timestamp, so tests never touch real timers.
 */
export class SoundRateLimiter {
  readonly #lastPlayedAt = new Map<string, number>();

  /** Returns true (and records the play) when `key` may sound at `nowMs`. */
  tryAcquire(key: string, nowMs: number, intervalMs: number): boolean {
    const last = this.#lastPlayedAt.get(key);
    if (last !== undefined && nowMs - last < intervalMs) return false;
    this.#lastPlayedAt.set(key, nowMs);
    return true;
  }

  reset(): void {
    this.#lastPlayedAt.clear();
  }
}

/** Haptic patterns (plan §8.6); feature-detected and throttled by the engine. */
export const HAPTIC_PATTERNS: Readonly<Record<string, readonly number[]>> = Object.freeze({
  'block-placed': Object.freeze([8]),
  'block-broken': Object.freeze([15]),
  landed: Object.freeze([30]),
  hurt: Object.freeze([40, 30, 40]),
  objective: Object.freeze([12, 40, 12]),
});

/** Minimum ms between haptics (hurt has its own, longer, gate in the engine). */
export const HAPTIC_MIN_INTERVAL_MS = 60;

export type MobTemperament = 'passive' | 'hostile';

const HOSTILE_HINTS: readonly string[] = [
  'zombie',
  'skeleton',
  'spider',
  'creeper',
  'slime',
  'witch',
  'phantom',
  'hostile',
  'monster',
  'goblin',
  'wolf', // angry by default in this synth; rename the kind to opt out
];

/** Classify a free-form mob kind string for voicing; unknown kinds are passive. */
export function classifyMobKind(kind: string): MobTemperament {
  const normalized = kind.toLowerCase();
  return HOSTILE_HINTS.some((hint) => normalized.includes(hint)) ? 'hostile' : 'passive';
}

/**
 * Generative harmony (plan §8.4): Am–F–C–G, one chord per bar-pair, MIDI
 * chord tones. Melody random-walks the A-minor pentatonic pool above it.
 */
export const CHORD_PROGRESSION: readonly (readonly number[])[] = Object.freeze([
  Object.freeze([57, 60, 64]), // Am
  Object.freeze([53, 57, 60]), // F
  Object.freeze([60, 64, 67]), // C
  Object.freeze([55, 59, 62]), // G
]);

export function chordAtBar(bar: number): readonly number[] {
  const index = ((Math.floor(bar) % CHORD_PROGRESSION.length) + CHORD_PROGRESSION.length) % CHORD_PROGRESSION.length;
  return CHORD_PROGRESSION[index] ?? CHORD_PROGRESSION[0] ?? [57, 60, 64];
}

/** A-minor pentatonic semitone offsets from the root. */
export const PENTATONIC_OFFSETS: readonly number[] = Object.freeze([0, 3, 5, 7, 10]);

/**
 * Pentatonic scale degree (any integer, wraps across octaves) -> MIDI note.
 * Degree 0 is the root; degree 5 is the root one octave up.
 */
export function pentatonicNote(degree: number, rootMidi = 69): number {
  const steps = PENTATONIC_OFFSETS.length;
  const octave = Math.floor(degree / steps);
  const offset = PENTATONIC_OFFSETS[((degree % steps) + steps) % steps] ?? 0;
  return rootMidi + octave * 12 + offset;
}

export interface AmbienceParams {
  /** 0 at deep night, 1 at full day (matches the world clock's daylight curve). */
  readonly daylight: number;
  readonly birdGain: number;
  readonly cricketGain: number;
  readonly windGain: number;
  readonly windFilterHz: number;
  /** Lowpass on the sfx bus; 400 Hz underwater, effectively open otherwise. */
  readonly sfxFilterHz: number;
  /** Lowpass on the music/ambience bus. */
  readonly musicFilterHz: number;
  /** Multiplier on pluck spacing: night music is sparser. */
  readonly pluckIntervalScale: number;
  readonly underwater: boolean;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Ambience mix from time of day. `dayFraction` follows the world clock:
 * 0.25 is noon-ish, night spans roughly 0.78–0.22 (see domain/clock.ts).
 * Underwater muffles both buses and silences wind/wildlife.
 */
export function ambienceParams(dayFraction: number, underwater: boolean): AmbienceParams {
  const fraction = Number.isNaN(dayFraction) ? 0.4 : ((dayFraction % 1) + 1) % 1;
  const sunElevation = Math.sin((fraction - 0.25) * Math.PI * 2);
  const daylight = smoothstep(-0.25, 0.55, sunElevation);
  const night = 1 - daylight;
  if (underwater) {
    return {
      daylight,
      birdGain: 0,
      cricketGain: 0,
      windGain: 0.012,
      windFilterHz: 240,
      sfxFilterHz: 400,
      musicFilterHz: 400,
      pluckIntervalScale: 1.4,
      underwater: true,
    };
  }
  return {
    daylight,
    birdGain: 0.05 * smoothstep(0.35, 0.85, daylight),
    cricketGain: 0.028 * smoothstep(0.55, 0.95, night),
    windGain: 0.03 + 0.02 * night,
    windFilterHz: 520 + 260 * daylight,
    sfxFilterHz: 18000,
    musicFilterHz: 12000 + 6000 * daylight,
    pluckIntervalScale: 1 + 0.7 * night,
    underwater: false,
  };
}
