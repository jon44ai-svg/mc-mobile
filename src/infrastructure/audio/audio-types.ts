/** Structural WebAudio subsets the engine uses; a real AudioContext satisfies them, tests inject fakes. */

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): unknown;
  cancelScheduledValues(startTime: number): unknown;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike | AudioParamLike): unknown;
  disconnect(): void;
}

export interface GainLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  detune: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q: AudioParamLike;
  gain: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface BufferSourceLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  playbackRate: AudioParamLike;
  start(when?: number, offset?: number): void;
  stop(when?: number): void;
}

export interface CompressorLike extends AudioNodeLike {
  threshold: AudioParamLike;
  knee: AudioParamLike;
  ratio: AudioParamLike;
  attack: AudioParamLike;
  release: AudioParamLike;
}

export interface DelayLike extends AudioNodeLike {
  delayTime: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  createGain(): GainLike;
  createOscillator(): OscillatorLike;
  createBiquadFilter(): BiquadLike;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): BufferSourceLike;
  createDynamicsCompressor(): CompressorLike;
  createDelay(maxDelayTime?: number): DelayLike;
  resume(): Promise<void>;
  close(): Promise<void>;
}

/** Timer seam so the music scheduler is testable without real intervals. */
export interface AudioTimerPort {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface ProceduralAudioOptions {
  readonly contextFactory?: () => AudioContextLike | null;
  readonly random?: () => number;
  readonly now?: () => number;
  readonly vibrate?: (pattern: readonly number[]) => void;
  readonly haptics?: boolean;
  readonly timer?: AudioTimerPort;
}

export const MAX_SFX_VOICES = 24;
export const CHORD_SECONDS = 8;
export const SCHEDULER_INTERVAL_MS = 50;
export const LOOKAHEAD_SECONDS = 0.18;
