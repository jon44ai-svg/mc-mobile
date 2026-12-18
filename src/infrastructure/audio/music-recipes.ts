/** Generative music/ambience recipes: harmony, pentatonic pool, day mix. */
import { DAY_START_TIME } from '../../config/config';
import { clamp01 } from './audio-math';

/**
 * Generative harmony: Am-F-C-G chord tones (MIDI); melody random-walks
 * the A-minor pentatonic pool above it. One chord per CHORD_SECONDS.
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
  const fraction = Number.isNaN(dayFraction) ? DAY_START_TIME : ((dayFraction % 1) + 1) % 1;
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
