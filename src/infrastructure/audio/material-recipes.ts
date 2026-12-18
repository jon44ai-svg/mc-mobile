/** Per-material synth recipes (data): filtered noise + thump + partials. */
import type { SoundMaterial } from '../../config/blocks';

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
  readonly noiseDecaySeconds: number;
  /** Staggered noise bursts (dirt crumbles twice). */
  readonly burstCount: number;
  readonly thumpType: OscillatorType;
  readonly thumpHz: number;
  readonly thumpEndHz: number;
  readonly thumpGain: number;
  readonly thumpDecaySeconds: number;
  /** Absolute sine partials in Hz (glass ping, water droplets); empty = none. */
  readonly partialsHz: readonly number[];
  readonly partialGain: number;
  readonly partialDecaySeconds: number;
}

function recipe(partial: Partial<MaterialRecipe> & Pick<MaterialRecipe, 'material'>): MaterialRecipe {
  return Object.freeze({
    noiseFilter: 'lowpass',
    noiseHz: 900,
    noiseSweepToHz: null,
    noiseQ: 0.7,
    noiseGain: 0.5,
    noiseDecaySeconds: 0.14,
    burstCount: 1,
    thumpType: 'sine',
    thumpHz: 80,
    thumpEndHz: 50,
    thumpGain: 0.4,
    thumpDecaySeconds: 0.12,
    partialsHz: [],
    partialGain: 0,
    partialDecaySeconds: 0.2,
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
    noiseDecaySeconds: 0.13,
    thumpHz: 70,
    thumpEndHz: 48,
    thumpGain: 0.35,
  }),
  dirt: recipe({
    material: 'dirt',
    noiseHz: 600,
    noiseGain: 0.5,
    noiseDecaySeconds: 0.11,
    burstCount: 2,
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
    noiseDecaySeconds: 0.08,
    thumpType: 'square',
    thumpHz: 320,
    thumpEndHz: 170,
    thumpGain: 0.12,
    thumpDecaySeconds: 0.05,
  }),
  wood: recipe({
    material: 'wood',
    noiseFilter: 'bandpass',
    noiseHz: 700,
    noiseQ: 2,
    noiseGain: 0.35,
    noiseDecaySeconds: 0.09,
    thumpType: 'triangle',
    thumpHz: 180,
    thumpEndHz: 90,
    thumpGain: 0.5,
    thumpDecaySeconds: 0.14,
  }),
  sand: recipe({
    material: 'sand',
    noiseFilter: 'highpass',
    noiseHz: 2000,
    noiseGain: 0.32,
    noiseDecaySeconds: 0.26,
    thumpHz: 90,
    thumpEndHz: 60,
    thumpGain: 0.14,
    thumpDecaySeconds: 0.1,
  }),
  glass: recipe({
    material: 'glass',
    noiseFilter: 'highpass',
    noiseHz: 3500,
    noiseGain: 0.3,
    noiseDecaySeconds: 0.22,
    thumpHz: 120,
    thumpEndHz: 90,
    thumpGain: 0.08,
    thumpDecaySeconds: 0.05,
    partialsHz: [2400, 3100, 4200],
    partialGain: 0.16,
    partialDecaySeconds: 0.35,
  }),
  leaves: recipe({
    material: 'leaves',
    noiseFilter: 'bandpass',
    noiseHz: 1400,
    noiseQ: 0.8,
    noiseGain: 0.4,
    noiseDecaySeconds: 0.19,
    thumpHz: 60,
    thumpEndHz: 45,
    thumpGain: 0.12,
    thumpDecaySeconds: 0.08,
  }),
  water: recipe({
    material: 'water',
    noiseFilter: 'bandpass',
    noiseHz: 400,
    noiseSweepToHz: 1200,
    noiseQ: 1.2,
    noiseGain: 0.45,
    noiseDecaySeconds: 0.36,
    thumpHz: 300,
    thumpEndHz: 520,
    thumpGain: 0.16,
    thumpDecaySeconds: 0.18,
    partialsHz: [880, 1320],
    partialGain: 0.05,
    partialDecaySeconds: 0.16,
  }),
  plant: recipe({
    material: 'plant',
    noiseFilter: 'bandpass',
    noiseHz: 1600,
    noiseQ: 1,
    noiseGain: 0.3,
    noiseDecaySeconds: 0.08,
    thumpHz: 110,
    thumpEndHz: 80,
    thumpGain: 0.1,
    thumpDecaySeconds: 0.06,
  }),
});

export const SOUND_MATERIALS: readonly SoundMaterial[] = Object.freeze(
  Object.keys(MATERIAL_RECIPES).filter((k): k is SoundMaterial => Object.hasOwn(MATERIAL_RECIPES, k)),
);
