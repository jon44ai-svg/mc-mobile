/**
 * Audio infrastructure barrel. The composition root constructs one
 * `ProceduralAudio` (or `NullAudio` when audio is disabled) and hands it to
 * the game as `IAudioPort`; nothing else should import these internals.
 */
export { NullAudio } from './null-audio';
export {
  CHORD_SECONDS,
  LOOKAHEAD_SECONDS,
  MAX_SFX_VOICES,
  ProceduralAudio,
  SCHEDULER_INTERVAL_MS,
  scaledIntensity,
} from './procedural-audio';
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
} from './procedural-audio';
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
  createSoundRateLimiter,
  ambienceParams,
  chordAtBar,
  clamp,
  clamp01,
  classifyMobKind,
  computeBusGains,
  crackScaling,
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
