/** Audio barrel: composition root constructs ProceduralAudio or NullAudio. */
export { scaledIntensity } from './audio-math';
export { CHORD_SECONDS, LOOKAHEAD_SECONDS, MAX_SFX_VOICES, SCHEDULER_INTERVAL_MS } from './audio-types';
export type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  AudioTimerPort,
  BiquadLike,
  BufferSourceLike,
  CompressorLike,
  DelayLike,
  GainLike,
  OscillatorLike,
  ProceduralAudioOptions,
} from './audio-types';
export { NullAudio } from './null-audio';
export { ProceduralAudio } from './procedural-audio';
export {
  ACTION_SCALING,
  CHORD_PROGRESSION,
  DEFAULT_RATE_LIMIT_MS,
  HAPTIC_MIN_INTERVAL_MS,
  HAPTIC_PATTERNS,
  MASTER_HEADROOM,
  MATERIAL_RECIPES,
  PENTATONIC_OFFSETS,
  RATE_LIMIT_MS,
  SOUND_MATERIALS,
  ambienceParams,
  chordAtBar,
  clamp,
  clamp01,
  classifyMobKind,
  computeBusGains,
  crackScaling,
  createSoundRateLimiter,
  envelopeGainAt,
  jitterFactor,
  midiToFrequency,
  pentatonicNote,
  volumeToGain,
} from './recipes';
export type {
  ActionScaling,
  AmbienceParams,
  BusGains,
  MaterialAction,
  MaterialRecipe,
  MobTemperament,
} from './recipes';
