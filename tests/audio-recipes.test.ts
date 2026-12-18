import { describe, expect, test } from 'vitest';

import { BLOCKS } from '../src/config/blocks';
import type { SoundMaterial } from '../src/config/blocks';
import {
  ACTION_SCALING,
  CHORD_PROGRESSION,
  HAPTIC_PATTERNS,
  MATERIAL_RECIPES,
  RATE_LIMIT_MS,
  SOUND_MATERIALS,
  createSoundRateLimiter,
  ambienceParams,
  chordAtBar,
  classifyMobKind,
  computeBusGains,
  crackScaling,
  envelopeGainAt,
  jitterFactor,
  midiToFrequency,
  pentatonicNote,
  volumeToGain,
} from '../src/infrastructure/audio/recipes';

const EXPECTED_MATERIALS: readonly SoundMaterial[] = [
  'grass',
  'dirt',
  'stone',
  'wood',
  'sand',
  'glass',
  'leaves',
  'water',
  'plant',
];

describe('material recipe table', () => {
  test('covers every sound material exactly once', () => {
    expect(new Set(SOUND_MATERIALS)).toEqual(new Set(EXPECTED_MATERIALS));
    expect(SOUND_MATERIALS).toHaveLength(EXPECTED_MATERIALS.length);
    for (const material of EXPECTED_MATERIALS) {
      expect(MATERIAL_RECIPES[material].material).toBe(material);
    }
  });

  test('every block in the registry maps to a recipe', () => {
    for (const def of Object.values(BLOCKS)) {
      expect(MATERIAL_RECIPES[def.sound]).toBeDefined();
    }
    // And every material is actually used by at least one block.
    const used = new Set(Object.values(BLOCKS).map((def) => def.sound));
    expect(used).toEqual(new Set(EXPECTED_MATERIALS));
  });

  test('recipe parameters are sane and characterful', () => {
    for (const recipe of Object.values(MATERIAL_RECIPES)) {
      expect(recipe.noiseHz).toBeGreaterThan(0);
      expect(recipe.noiseGain).toBeGreaterThan(0);
      expect(recipe.noiseGain).toBeLessThanOrEqual(1);
      expect(recipe.noiseDecaySeconds).toBeGreaterThan(0);
      expect(recipe.burstCount).toBeGreaterThanOrEqual(1);
      expect(recipe.thumpHz).toBeGreaterThan(0);
      expect(recipe.thumpGain).toBeGreaterThan(0);
      expect(recipe.thumpDecaySeconds).toBeGreaterThan(0);
    }
    expect(MATERIAL_RECIPES.stone.noiseFilter).toBe('bandpass');
    expect(MATERIAL_RECIPES.stone.noiseQ).toBeGreaterThan(4);
    expect(MATERIAL_RECIPES.dirt.burstCount).toBe(2);
    expect(MATERIAL_RECIPES.glass.partialsHz.length).toBeGreaterThanOrEqual(3);
    expect(MATERIAL_RECIPES.water.noiseSweepToHz).toBeGreaterThan(MATERIAL_RECIPES.water.noiseHz);
    expect(MATERIAL_RECIPES.sand.noiseFilter).toBe('highpass');
    expect(MATERIAL_RECIPES.wood.thumpHz).toBeGreaterThan(MATERIAL_RECIPES.wood.thumpEndHz);
  });

  test('action scaling: place is lower/shorter, step is quieter than break', () => {
    expect(ACTION_SCALING.break).toEqual({ pitchMul: 1, gainMul: 1, decayMul: 1, filterMul: 1 });
    expect(ACTION_SCALING.place.pitchMul).toBeLessThan(1);
    expect(ACTION_SCALING.place.decayMul).toBeLessThan(1);
    expect(ACTION_SCALING.step.gainMul).toBeLessThan(ACTION_SCALING.place.gainMul);
  });

  test('crack scaling rises in pitch and gain with progress', () => {
    const early = crackScaling(0);
    const late = crackScaling(1);
    expect(late.pitchMul).toBeGreaterThan(early.pitchMul);
    expect(late.gainMul).toBeGreaterThan(early.gainMul);
    expect(crackScaling(-5)).toEqual(early);
    expect(crackScaling(99)).toEqual(late);
    expect(crackScaling(Number.NaN).pitchMul).toBeCloseTo(early.pitchMul);
  });
});

describe('pure audio math', () => {
  test('midiToFrequency anchors A4 and octaves', () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBe(880);
    expect(midiToFrequency(57)).toBe(220);
    expect(midiToFrequency(60)).toBeCloseTo(261.63, 2);
  });

  test('pentatonicNote walks degrees across octaves, including negatives', () => {
    expect(pentatonicNote(0)).toBe(69);
    expect(pentatonicNote(1)).toBe(72);
    expect(pentatonicNote(4)).toBe(79);
    expect(pentatonicNote(5)).toBe(81);
    expect(pentatonicNote(-1)).toBe(67);
    expect(pentatonicNote(-5)).toBe(57);
    expect(pentatonicNote(0, 57)).toBe(57);
  });

  test('chord progression is Am-F-C-G and wraps by bar', () => {
    expect(CHORD_PROGRESSION).toHaveLength(4);
    expect(chordAtBar(0)).toEqual([57, 60, 64]);
    expect(chordAtBar(1)).toEqual([53, 57, 60]);
    expect(chordAtBar(4)).toEqual(chordAtBar(0));
    expect(chordAtBar(-1)).toEqual(chordAtBar(3));
    for (const chord of CHORD_PROGRESSION) {
      for (const midi of chord) expect(midiToFrequency(midi)).toBeGreaterThan(0);
    }
  });

  test('volume curve and bus gains clamp, mute and survive NaN', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(0.5)).toBe(0.25);
    expect(volumeToGain(2)).toBe(1);
    expect(volumeToGain(-1)).toBe(0);
    expect(volumeToGain(Number.NaN)).toBe(0);

    const gains = computeBusGains(0.5, 0.3, false);
    expect(gains.sfx).toBeCloseTo(0.25);
    expect(gains.music).toBeCloseTo(0.09);
    expect(gains.master).toBeGreaterThan(0);
    expect(gains.master).toBeLessThan(1);

    const muted = computeBusGains(0.5, 0.3, true);
    expect(muted.master).toBe(0);
    expect(muted.sfx).toBe(gains.sfx); // unmute restores without re-setting volumes
    expect(computeBusGains(Number.NaN, Number.NaN, false)).toMatchObject({ sfx: 0, music: 0 });
  });

  test('jitterFactor stays within bounds', () => {
    expect(jitterFactor(0.5, 0.06)).toBe(1);
    expect(jitterFactor(0, 0.06)).toBeCloseTo(0.94);
    expect(jitterFactor(1, 0.06)).toBeCloseTo(1.06);
    expect(jitterFactor(99, 0.1)).toBeCloseTo(1.1);
  });

  test('envelopeGainAt attacks, peaks and decays to silence', () => {
    expect(envelopeGainAt(0, 0.01, 0.2, 0.8)).toBe(0);
    expect(envelopeGainAt(0.005, 0.01, 0.2, 0.8)).toBeCloseTo(0.4);
    expect(envelopeGainAt(0.01, 0.01, 0.2, 0.8)).toBeCloseTo(0.8);
    const mid = envelopeGainAt(0.11, 0.01, 0.2, 0.8);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.8);
    expect(envelopeGainAt(0.21, 0.01, 0.2, 0.8)).toBe(0);
    expect(envelopeGainAt(1, 0.01, 0.2, 0.8)).toBe(0);
    expect(envelopeGainAt(0.05, 0.01, 0.2, 0)).toBe(0);
  });

  test('classifyMobKind separates hostile from passive, unknown is passive', () => {
    expect(classifyMobKind('zombie')).toBe('hostile');
    expect(classifyMobKind('Skeleton-Archer')).toBe('hostile');
    expect(classifyMobKind('creeper')).toBe('hostile');
    expect(classifyMobKind('pig')).toBe('passive');
    expect(classifyMobKind('chicken')).toBe('passive');
    expect(classifyMobKind('mystery-blob')).toBe('passive');
  });

  test('haptic patterns and rate limits exist for the feedback events', () => {
    for (const type of ['block-broken', 'block-placed', 'hurt', 'landed', 'objective'] as const) {
      expect(HAPTIC_PATTERNS[type]?.length).toBeGreaterThan(0);
    }
    expect(RATE_LIMIT_MS['block-crack']).toBeGreaterThan(0);
    expect(RATE_LIMIT_MS['ui-click']).toBeLessThan(RATE_LIMIT_MS['mob-sound'] ?? 0);
  });
});

describe('createSoundRateLimiter', () => {
  test('identical keys are limited, distinct keys are not', () => {
    const limiter = createSoundRateLimiter();
    expect(limiter.tryAcquire('break:stone', 0, 50)).toBe(true);
    expect(limiter.tryAcquire('break:stone', 30, 50)).toBe(false);
    expect(limiter.tryAcquire('break:wood', 30, 50)).toBe(true);
    expect(limiter.tryAcquire('break:stone', 50, 50)).toBe(true);
    limiter.reset();
    expect(limiter.tryAcquire('break:stone', 51, 50)).toBe(true);
  });
});

describe('ambienceParams', () => {
  test('midday: birds on, crickets off, filters open', () => {
    const params = ambienceParams(0.4, false);
    expect(params.daylight).toBeGreaterThan(0.9);
    expect(params.birdGain).toBeGreaterThan(0);
    expect(params.cricketGain).toBe(0);
    expect(params.sfxFilterHz).toBeGreaterThan(10000);
    expect(params.musicFilterHz).toBeGreaterThan(10000);
    expect(params.pluckIntervalScale).toBeCloseTo(1);
  });

  test('deep night: crickets on, birds off, music sparser and darker', () => {
    const day = ambienceParams(0.4, false);
    const night = ambienceParams(0.95, false);
    expect(night.daylight).toBe(0);
    expect(night.birdGain).toBe(0);
    expect(night.cricketGain).toBeGreaterThan(0);
    expect(night.windGain).toBeGreaterThan(day.windGain);
    expect(night.musicFilterHz).toBeLessThan(day.musicFilterHz);
    expect(night.pluckIntervalScale).toBeGreaterThan(day.pluckIntervalScale);
  });

  test('dawn/dusk are transitional, not binary', () => {
    const dawn = ambienceParams(0.27, false);
    expect(dawn.daylight).toBeGreaterThan(0);
    expect(dawn.daylight).toBeLessThan(1);
  });

  test('underwater muffles both buses and silences wildlife', () => {
    const params = ambienceParams(0.4, true);
    expect(params.sfxFilterHz).toBe(400);
    expect(params.musicFilterHz).toBe(400);
    expect(params.birdGain).toBe(0);
    expect(params.cricketGain).toBe(0);
    expect(params.underwater).toBe(true);
  });

  test('day fraction wraps and NaN defaults to daytime', () => {
    expect(ambienceParams(1.4, false)).toEqual(ambienceParams(0.4, false));
    expect(ambienceParams(-0.6, false)).toEqual(ambienceParams(0.4, false));
    expect(ambienceParams(Number.NaN, false).daylight).toBeGreaterThan(0.9);
  });
});
