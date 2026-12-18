/**
 * Procedural WebAudio adapter for `IAudioPort` — zero assets, zero network.
 *
 * Graph: `sfx bus -> sfx lowpass -> master -> compressor -> destination` and
 * `music/ambient buses -> music lowpass -> master`. The lowpasses sit wide
 * open normally and close to 400 Hz underwater. Every sound is synthesized
 * from one shared white-noise buffer plus oscillators shaped by the pure
 * recipes in `./recipes`.
 *
 * Lifecycle: the AudioContext is created lazily in `unlock()` (call it from
 * a user gesture, e.g. the Play tap). Music/ambience scheduling runs only
 * while unlocked, unmuted and music volume > 0. `dispose()` is terminal and
 * idempotent. All platform seams (context factory, clock, randomness,
 * vibration, timers) are injectable ports so tests run with a fake context
 * and no DOM.
 */
import { blockDef } from '../../config/blocks';
import type { SoundMaterial } from '../../config/blocks';
import type { GameEvent, IAudioPort } from '../../domain/contracts';
import {
  ACTION_SCALING,
  DEFAULT_RATE_LIMIT_MS,
  HAPTIC_MIN_INTERVAL_MS,
  HAPTIC_PATTERNS,
  MATERIAL_RECIPES,
  RATE_LIMIT_MS,
  createSoundRateLimiter,
  ambienceParams,
  chordAtBar,
  clamp,
  clamp01,
  classifyMobKind,
  computeBusGains,
  crackScaling,
  jitterFactor,
  midiToFrequency,
  pentatonicNote,
} from './recipes';
import type { ActionScaling, AmbienceParams, MaterialAction } from './recipes';

/** Minimal structural subset of AudioParam the engine uses (fake-friendly). */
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

/**
 * Minimal structural subset of AudioContext. A real `AudioContext` satisfies
 * this as-is; tests inject a recording fake through `contextFactory`.
 */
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
  /** Defaults to `window.AudioContext ?? webkitAudioContext`, guarded. */
  readonly contextFactory?: () => AudioContextLike | null;
  /** Random source in [0, 1); inject a seeded PRNG for determinism. */
  readonly random?: () => number;
  /** Millisecond clock for rate limiting / haptic throttling. */
  readonly now?: () => number;
  /** Vibration sink; defaults to guarded `navigator.vibrate`. */
  readonly vibrate?: (pattern: readonly number[]) => void;
  /** Haptics on break/place/hurt/land/objective. Default true. */
  readonly haptics?: boolean;
  readonly timer?: AudioTimerPort;
}

export const MAX_SFX_VOICES = 24;
export const CHORD_SECONDS = 8;
export const SCHEDULER_INTERVAL_MS = 50;
export const LOOKAHEAD_SECONDS = 0.18;

type Stoppable = OscillatorLike | BufferSourceLike;

interface Voice {
  readonly endAt: number;
  readonly sources: readonly Stoppable[];
  readonly nodes: readonly AudioNodeLike[];
}

interface VoicePart {
  readonly endAt: number;
  readonly sources: Stoppable[];
  readonly nodes: AudioNodeLike[];
}

interface AudioGraph {
  readonly ctx: AudioContextLike;
  readonly master: GainLike;
  readonly sfxBus: GainLike;
  readonly musicBus: GainLike;
  readonly ambientBus: GainLike;
  readonly sfxFilter: BiquadLike;
  readonly musicFilter: BiquadLike;
  readonly delaySend: GainLike;
  readonly noiseBuffer: AudioBufferLike;
  readonly nodes: readonly AudioNodeLike[];
}

interface WindBed {
  readonly sources: readonly Stoppable[];
  readonly nodes: readonly AudioNodeLike[];
  readonly filter: BiquadLike;
  readonly gain: GainLike;
}

function defaultContextFactory(): AudioContextLike | null {
  const scope = globalThis as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function defaultVibrate(pattern: readonly number[]): void {
  const nav = (globalThis as { navigator?: { vibrate?: (p: number[]) => boolean } }).navigator;
  try {
    nav?.vibrate?.([...pattern]);
  } catch {
    // Unsupported / blocked vibration is a silent no-op, never an error.
  }
}

const defaultTimer: AudioTimerPort = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (handle) => {
    globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>);
  },
};

/** Impact/amount payloads may be normalized or physical; squash both to [0, 1]. */
export function scaledIntensity(value: number, fullScale: number): number {
  if (Number.isNaN(value) || value <= 0) return 0;
  if (value <= 1) return value;
  return clamp01(value / fullScale);
}

export class ProceduralAudio implements IAudioPort {
  readonly #contextFactory: () => AudioContextLike | null;
  readonly #random: () => number;
  readonly #now: () => number;
  readonly #vibrate: (pattern: readonly number[]) => void;
  readonly #hapticsEnabled: boolean;
  readonly #timer: AudioTimerPort;
  readonly #rateLimiter = createSoundRateLimiter();

  #graph: AudioGraph | null = null;
  #disposed = false;
  #sfxVolume = 1;
  #musicVolume = 0.6;
  #muted = false;
  #paused = false;
  #ambience: AmbienceParams = ambienceParams(0.4, false);
  #lastHapticAt = Number.NEGATIVE_INFINITY;
  #lastHurtHapticAt = Number.NEGATIVE_INFINITY;

  #sfxVoices: Voice[] = [];
  #musicVoices: Voice[] = [];
  #wind: WindBed | null = null;

  #timerHandle: unknown = null;
  #barIndex = 0;
  #melodyDegree = 4;
  #nextChordAt = 0;
  #nextPluckAt = 0;
  #nextBirdAt = 0;
  #nextCricketAt = 0;
  #nextBubbleAt = 0;

  constructor(options: ProceduralAudioOptions = {}) {
    this.#contextFactory = options.contextFactory ?? defaultContextFactory;
    this.#random = options.random ?? Math.random;
    this.#now = options.now ?? (() => performance.now());
    this.#vibrate = options.vibrate ?? defaultVibrate;
    this.#hapticsEnabled = options.haptics ?? true;
    this.#timer = options.timer ?? defaultTimer;
  }

  get isUnlocked(): boolean {
    return this.#graph !== null;
  }

  get isDisposed(): boolean {
    return this.#disposed;
  }

  get isPaused(): boolean {
    return this.#paused;
  }

  /**
   * Halt generative music/ambience/wildlife (game paused). SFX still play
   * so pause-menu UI clicks stay audible. Idempotent; resume() restarts.
   */
  pause(): void {
    if (this.#disposed || this.#paused) return;
    this.#paused = true;
    this.#syncLifecycle();
    for (const voice of this.#musicVoices) this.#silenceVoice(voice);
    this.#musicVoices = [];
  }

  resume(): void {
    if (this.#disposed || !this.#paused) return;
    this.#paused = false;
    this.#syncLifecycle();
  }

  /**
   * Create/resume the context. Call from a user gesture; safe to call on
   * every gesture (also recovers iOS `interrupted`/`suspended` contexts).
   * A no-op after dispose or when WebAudio is unavailable (stays silent,
   * retries on the next unlock).
   */
  unlock(): void {
    if (this.#disposed) return;
    if (!this.#graph) {
      const ctx = this.#contextFactory();
      if (!ctx) return;
      try {
        this.#graph = this.#buildGraph(ctx);
      } catch {
        this.#graph = null;
        return;
      }
      this.#applyVolumes();
      this.#applyAmbience();
    }
    void this.#graph.ctx.resume().catch(() => undefined);
    this.#syncLifecycle();
  }

  setVolumes(sfx: number, music: number, muted: boolean): void {
    if (this.#disposed) return;
    this.#sfxVolume = clamp01(sfx);
    this.#musicVolume = clamp01(music);
    this.#muted = muted;
    this.#applyVolumes();
    this.#syncLifecycle();
  }

  setAmbience(dayFraction: number, underwater: boolean): void {
    if (this.#disposed) return;
    this.#ambience = ambienceParams(dayFraction, underwater);
    this.#applyAmbience();
  }

  play(event: GameEvent): void {
    if (this.#disposed) return;
    const nowMs = this.#now();
    const key = this.#rateLimitKey(event);
    const interval = RATE_LIMIT_MS[event.type] ?? DEFAULT_RATE_LIMIT_MS;
    if (!this.#rateLimiter.tryAcquire(key, nowMs, interval)) return;

    this.#maybeHaptic(event, nowMs);

    const graph = this.#graph;
    if (!graph || this.#muted || this.#sfxVolume <= 0) return;
    const priority = event.type === 'hurt' || event.type === 'died' || event.type === 'objective' ? 2 : 1;
    const lowPriority = event.type === 'step' || event.type === 'block-crack' || event.type === 'ui-click';
    if (!this.#ensureSfxCapacity(lowPriority ? 0 : priority)) return;

    const at = graph.ctx.currentTime;
    const parts: VoicePart[] = [];
    switch (event.type) {
      case 'block-broken':
        parts.push(...this.#materialVoice(this.#materialOf(event.blockId), 'break', at));
        break;
      case 'block-placed':
        parts.push(...this.#materialVoice(this.#materialOf(event.blockId), 'place', at));
        break;
      case 'block-crack':
        // The crack event carries no blockId, so ticks use the stone family.
        parts.push(...this.#materialVoice('stone', 'break', at, crackScaling(event.progress), true));
        break;
      case 'step':
        parts.push(...this.#materialVoice(this.#materialOf(event.blockId), 'step', at));
        break;
      case 'jumped':
        parts.push(this.#noiseBurst(graph.sfxBus, at, 'bandpass', 500, 1150, 1, 0.1, 0.18));
        parts.push(this.#tone(graph.sfxBus, at, 'sine', 300, 430, 0.035, 0.16));
        break;
      case 'landed': {
        const intensity = scaledIntensity(event.impact, 14);
        parts.push(this.#tone(graph.sfxBus, at, 'sine', 92, 44, 0.08 + 0.5 * intensity, 0.14 + 0.12 * intensity));
        parts.push(this.#noiseBurst(graph.sfxBus, at, 'lowpass', 520, null, 0.7, 0.05 + 0.3 * intensity, 0.12));
        break;
      }
      case 'hurt': {
        const intensity = scaledIntensity(event.amount, 20);
        parts.push(this.#tone(graph.sfxBus, at, 'square', 160, 110, 0.16 + 0.14 * intensity, 0.18));
        break;
      }
      case 'died':
        parts.push(this.#tone(graph.sfxBus, at, 'triangle', 392, 392, 0.2, 0.32));
        parts.push(this.#tone(graph.sfxBus, at + 0.22, 'triangle', 294, 294, 0.2, 0.36));
        parts.push(this.#tone(graph.sfxBus, at + 0.46, 'triangle', 196, 98, 0.22, 0.7));
        parts.push(this.#noiseBurst(graph.sfxBus, at, 'lowpass', 700, null, 0.7, 0.14, 0.4));
        break;
      case 'respawned':
        parts.push(...this.#noteSequence(graph.sfxBus, at, [523.25, 659.25, 783.99], 0.09, 0.1, 0.4));
        break;
      case 'item-gained': {
        const gain = 0.09 + 0.03 * clamp(event.count, 0, 4);
        parts.push(...this.#noteSequence(graph.sfxBus, at, [880, 1318.5], 0.07, gain, 0.32));
        break;
      }
      case 'crafted':
        parts.push(...this.#noteSequence(graph.sfxBus, at, [659.25, 880, 1108.7], 0.08, 0.12, 0.42, 'triangle'));
        break;
      case 'objective':
        parts.push(
          ...this.#noteSequence(graph.sfxBus, at, [523.25, 659.25, 783.99, 1046.5], 0.11, 0.14, 0.55, 'triangle'),
        );
        break;
      case 'saved':
        parts.push(...this.#noteSequence(graph.sfxBus, at, [1046.5, 1568], 0.08, 0.06, 0.28));
        break;
      case 'save-failed':
        parts.push(...this.#noteSequence(graph.sfxBus, at, [392, 311, 233], 0.12, 0.12, 0.4, 'square'));
        break;
      case 'ui-click':
        parts.push(this.#tone(graph.sfxBus, at, 'triangle', 1000, 820, 0.07, 0.045));
        break;
      case 'place-blocked':
        // Dull low thock: audible "that did not place" feedback.
        parts.push(this.#tone(graph.sfxBus, at, 'sine', 180, 120, 0.09, 0.12));
        break;
      case 'mob-spawned':
        parts.push(
          classifyMobKind(event.kind) === 'hostile'
            ? this.#tone(graph.sfxBus, at, 'sawtooth', 98, 73, 0.08, 0.3, 320)
            : this.#tone(graph.sfxBus, at, 'sine', 500, 720, 0.05, 0.16),
        );
        break;
      case 'mob-died':
        parts.push(
          ...(classifyMobKind(event.kind) === 'hostile'
            ? this.#hostileGrowl(at, 0.16, 0.5, 82, 41)
            : [this.#tone(graph.sfxBus, at, 'sine', 920, 460, 0.12, 0.3)]),
        );
        break;
      case 'mob-sound':
        parts.push(...this.#mobSound(event.kind, at));
        break;
      case 'day-phase':
        parts.push(...this.#dayPhaseSound(event.phase, at));
        break;
      default: {
        const exhaustive: never = event;
        return exhaustive;
      }
    }
    this.#registerVoice(this.#sfxVoices, parts);
  }

  /** Terminal and idempotent: stops timers/voices/wind and closes the context. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#stopScheduler();
    this.#stopWind();
    for (const voice of [...this.#sfxVoices, ...this.#musicVoices]) this.#silenceVoice(voice);
    this.#sfxVoices = [];
    this.#musicVoices = [];
    const graph = this.#graph;
    this.#graph = null;
    if (graph) {
      for (const node of graph.nodes) {
        try {
          node.disconnect();
        } catch {
          // Already disconnected; dispose must never throw.
        }
      }
      void graph.ctx.close().catch(() => undefined);
    }
  }

  // -- graph construction ---------------------------------------------------

  #buildGraph(ctx: AudioContextLike): AudioGraph {
    const master = ctx.createGain();
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;
    master.connect(compressor);
    compressor.connect(ctx.destination);

    const sfxFilter = ctx.createBiquadFilter();
    sfxFilter.type = 'lowpass';
    sfxFilter.frequency.value = this.#ambience.sfxFilterHz;
    sfxFilter.connect(master);
    const sfxBus = ctx.createGain();
    sfxBus.connect(sfxFilter);

    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = this.#ambience.musicFilterHz;
    musicFilter.connect(master);
    const musicBus = ctx.createGain();
    musicBus.connect(musicFilter);
    const ambientBus = ctx.createGain();
    ambientBus.connect(musicBus);

    // Feedback-delay send for pluck space (0.38s, fb 0.35, lowpassed return).
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.38;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.35;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 1800;
    const delaySend = ctx.createGain();
    delaySend.gain.value = 0.5;
    delaySend.connect(delay);
    delay.connect(delayFilter);
    delayFilter.connect(feedback);
    feedback.connect(delay);
    delayFilter.connect(musicBus);

    const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const channel = noiseBuffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = this.#random() * 2 - 1;

    return {
      ctx,
      master,
      sfxBus,
      musicBus,
      ambientBus,
      sfxFilter,
      musicFilter,
      delaySend,
      noiseBuffer,
      nodes: [
        master,
        compressor,
        sfxFilter,
        sfxBus,
        musicFilter,
        musicBus,
        ambientBus,
        delay,
        feedback,
        delayFilter,
        delaySend,
      ],
    };
  }

  #applyVolumes(): void {
    const graph = this.#graph;
    if (!graph) return;
    const gains = computeBusGains(this.#sfxVolume, this.#musicVolume, this.#muted);
    const now = graph.ctx.currentTime;
    graph.master.gain.setTargetAtTime(gains.master, now, 0.03);
    graph.sfxBus.gain.setTargetAtTime(gains.sfx, now, 0.03);
    graph.musicBus.gain.setTargetAtTime(gains.music, now, 0.03);
  }

  #applyAmbience(): void {
    const graph = this.#graph;
    if (!graph) return;
    const now = graph.ctx.currentTime;
    graph.sfxFilter.frequency.setTargetAtTime(this.#ambience.sfxFilterHz, now, 0.05);
    graph.musicFilter.frequency.setTargetAtTime(this.#ambience.musicFilterHz, now, 0.05);
    if (this.#wind) {
      this.#wind.filter.frequency.setTargetAtTime(this.#ambience.windFilterHz, now, 0.2);
      this.#wind.gain.gain.setTargetAtTime(this.#ambience.windGain, now, 0.2);
    }
  }

  // -- lifecycle: scheduler + wind run only while audible -------------------

  #syncLifecycle(): void {
    const audible = this.#graph !== null && !this.#muted && !this.#paused && this.#musicVolume > 0 && !this.#disposed;
    if (audible) {
      this.#startWind();
      this.#startScheduler();
    } else {
      this.#stopScheduler();
      this.#stopWind();
    }
  }

  #startScheduler(): void {
    const graph = this.#graph;
    if (!graph || this.#timerHandle !== null) return;
    const now = graph.ctx.currentTime;
    this.#nextChordAt = now + 0.05;
    this.#nextPluckAt = now + 0.5;
    this.#nextBirdAt = now + 2 + this.#random() * 6;
    this.#nextCricketAt = now + 1;
    this.#nextBubbleAt = now + 0.8;
    this.#timerHandle = this.#timer.setInterval(() => this.#schedulerTick(), SCHEDULER_INTERVAL_MS);
    this.#schedulerTick();
  }

  #stopScheduler(): void {
    if (this.#timerHandle === null) return;
    this.#timer.clearInterval(this.#timerHandle);
    this.#timerHandle = null;
  }

  #schedulerTick(): void {
    const graph = this.#graph;
    if (!graph || this.#disposed) return;
    const now = graph.ctx.currentTime;
    this.#pruneVoices(this.#sfxVoices, now);
    this.#pruneVoices(this.#musicVoices, now);
    // After a suspended tab the ctx clock may have jumped; never burst-schedule.
    if (this.#nextChordAt < now - 0.5) this.#nextChordAt = now + 0.05;
    if (this.#nextPluckAt < now - 0.5) this.#nextPluckAt = now + 0.3;
    if (this.#nextBirdAt < now - 0.5) this.#nextBirdAt = now + 2;
    if (this.#nextCricketAt < now - 0.5) this.#nextCricketAt = now + 1;
    if (this.#nextBubbleAt < now - 0.5) this.#nextBubbleAt = now + 0.8;

    const horizon = now + LOOKAHEAD_SECONDS;
    while (this.#nextChordAt < horizon) {
      this.#schedulePad(this.#nextChordAt);
      this.#barIndex += 1;
      this.#nextChordAt += CHORD_SECONDS;
    }
    while (this.#nextPluckAt < horizon) {
      this.#schedulePluck(this.#nextPluckAt);
      this.#nextPluckAt += (0.9 + this.#random() * 1.7) * this.#ambience.pluckIntervalScale;
    }
    while (this.#nextBirdAt < horizon) {
      if (this.#ambience.birdGain > 0.004) this.#scheduleBird(this.#nextBirdAt);
      this.#nextBirdAt += 4 + this.#random() * 8;
    }
    while (this.#nextCricketAt < horizon) {
      if (this.#ambience.cricketGain > 0.004) this.#scheduleCricket(this.#nextCricketAt);
      this.#nextCricketAt += 0.9 + this.#random() * 1.4;
    }
    while (this.#nextBubbleAt < horizon) {
      if (this.#ambience.underwater) this.#scheduleBubble(this.#nextBubbleAt);
      this.#nextBubbleAt += 0.7 + this.#random() * 1.8;
    }
  }

  #startWind(): void {
    const graph = this.#graph;
    if (!graph || this.#wind) return;
    const ctx = graph.ctx;
    const source = ctx.createBufferSource();
    source.buffer = graph.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = this.#ambience.windFilterHz;
    filter.Q.value = 0.6;
    const gain = ctx.createGain();
    gain.gain.value = this.#ambience.windGain;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(graph.ambientBus);

    // Slow LFOs wander the bandpass centre and the level so wind breathes.
    const freqLfo = ctx.createOscillator();
    freqLfo.type = 'sine';
    freqLfo.frequency.value = 0.07;
    const freqDepth = ctx.createGain();
    freqDepth.gain.value = 170;
    freqLfo.connect(freqDepth);
    freqDepth.connect(filter.frequency);
    const gainLfo = ctx.createOscillator();
    gainLfo.type = 'sine';
    gainLfo.frequency.value = 0.045;
    const gainDepth = ctx.createGain();
    gainDepth.gain.value = 0.012;
    gainLfo.connect(gainDepth);
    gainDepth.connect(gain.gain);

    const now = ctx.currentTime;
    source.start(now);
    freqLfo.start(now);
    gainLfo.start(now);
    this.#wind = {
      sources: [source, freqLfo, gainLfo],
      nodes: [source, filter, gain, freqLfo, freqDepth, gainLfo, gainDepth],
      filter,
      gain,
    };
  }

  #stopWind(): void {
    const wind = this.#wind;
    if (!wind) return;
    this.#wind = null;
    for (const source of wind.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    for (const node of wind.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  // -- generative music & wildlife ------------------------------------------

  #schedulePad(at: number): void {
    const graph = this.#graph;
    if (!graph) return;
    const ctx = graph.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 480 + 420 * this.#ambience.daylight;
    filter.connect(graph.musicBus);
    const parts: VoicePart[] = [];
    for (const midi of chordAtBar(this.#barIndex)) {
      const hz = midiToFrequency(midi);
      for (const detuneCents of [-4, 4]) {
        parts.push(this.#tone(filter, at, 'triangle', hz, hz, 0.028, CHORD_SECONDS - 1.5, null, 2, detuneCents));
      }
    }
    // Root reinforcement an octave down, very quiet.
    const root = chordAtBar(this.#barIndex)[0] ?? 57;
    parts.push(
      this.#tone(
        filter,
        at,
        'sine',
        midiToFrequency(root - 12),
        midiToFrequency(root - 12),
        0.02,
        CHORD_SECONDS - 1.5,
        null,
        2,
      ),
    );
    this.#registerVoice(this.#musicVoices, [...parts, { endAt: at + CHORD_SECONDS + 1, sources: [], nodes: [filter] }]);
  }

  #schedulePluck(at: number): void {
    const graph = this.#graph;
    if (!graph) return;
    if (this.#random() < 0.38) return; // phrase rests
    const step = Math.floor(this.#random() * 5) - 2;
    this.#melodyDegree = clamp(this.#melodyDegree + step, -5, 10);
    const hz = midiToFrequency(pentatonicNote(this.#melodyDegree));
    const humanized = at + (this.#random() * 2 - 1) * 0.015;
    const parts = [
      this.#tone(graph.musicBus, humanized, 'triangle', hz, hz, 0.11, 1.8),
      this.#tone(graph.musicBus, humanized, 'sine', hz * 2, hz * 2, 0.035, 1.1),
      this.#tone(graph.delaySend, humanized, 'triangle', hz, hz, 0.11, 1.8),
    ];
    this.#registerVoice(this.#musicVoices, parts);
  }

  #scheduleBird(at: number): void {
    const graph = this.#graph;
    if (!graph) return;
    const base = 2400 + this.#random() * 900;
    const gain = this.#ambience.birdGain;
    const parts = [
      this.#tone(graph.ambientBus, at, 'sine', base, base * 1.35, gain, 0.09),
      this.#tone(graph.ambientBus, at + 0.14, 'sine', base * 1.2, base * 0.92, gain * 0.85, 0.11),
    ];
    if (this.#random() < 0.5) {
      parts.push(this.#tone(graph.ambientBus, at + 0.32, 'sine', base, base * 1.28, gain * 0.7, 0.08));
    }
    this.#registerVoice(this.#musicVoices, parts);
  }

  #scheduleCricket(at: number): void {
    const graph = this.#graph;
    if (!graph) return;
    const ctx = graph.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 4200;
    const gain = ctx.createGain();
    const peak = this.#ambience.cricketGain;
    gain.gain.setValueAtTime(0.0001, at);
    for (let pulse = 0; pulse < 3; pulse++) {
      const start = at + pulse * 0.11;
      gain.gain.linearRampToValueAtTime(peak, start + 0.02);
      gain.gain.linearRampToValueAtTime(0.0001, start + 0.07);
    }
    osc.connect(gain);
    gain.connect(graph.ambientBus);
    osc.start(at);
    osc.stop(at + 0.4);
    this.#registerVoice(this.#musicVoices, [{ endAt: at + 0.45, sources: [osc], nodes: [osc, gain] }]);
  }

  #scheduleBubble(at: number): void {
    const graph = this.#graph;
    if (!graph) return;
    const base = 260 + this.#random() * 160;
    this.#registerVoice(this.#musicVoices, [this.#tone(graph.ambientBus, at, 'sine', base, base * 2.3, 0.045, 0.22)]);
  }

  // -- event voicing ----------------------------------------------------------

  #materialOf(blockId: number): SoundMaterial {
    return blockDef(blockId)?.sound ?? 'stone';
  }

  #rateLimitKey(event: GameEvent): string {
    switch (event.type) {
      case 'block-broken':
      case 'block-placed':
      case 'step':
        return `${event.type}:${this.#materialOf(event.blockId)}`;
      case 'mob-sound':
      case 'mob-spawned':
      case 'mob-died':
        return `${event.type}:${event.kind.toLowerCase()}`;
      default:
        return event.type;
    }
  }

  #maybeHaptic(event: GameEvent, nowMs: number): void {
    if (!this.#hapticsEnabled) return;
    let pattern: readonly number[] | undefined = HAPTIC_PATTERNS[event.type];
    if (event.type === 'landed' && scaledIntensity(event.impact, 14) < 0.55) pattern = undefined;
    if (!pattern) return;
    if (event.type === 'hurt') {
      // Hurt bypasses the general throttle but has its own longer gate.
      if (nowMs - this.#lastHurtHapticAt < 200) return;
      this.#lastHurtHapticAt = nowMs;
    } else {
      if (nowMs - this.#lastHapticAt < HAPTIC_MIN_INTERVAL_MS) return;
      this.#lastHapticAt = nowMs;
    }
    this.#vibrate(pattern);
  }

  #materialVoice(
    material: SoundMaterial,
    action: MaterialAction,
    at: number,
    scaling: ActionScaling = ACTION_SCALING[action],
    noiseOnly = false,
  ): VoicePart[] {
    const graph = this.#graph;
    if (!graph) return [];
    const recipe = MATERIAL_RECIPES[material];
    const pitch = jitterFactor(this.#random(), 0.06) * scaling.pitchMul;
    const gainJitter = jitterFactor(this.#random(), 0.1);
    const parts: VoicePart[] = [];
    for (let burst = 0; burst < recipe.bursts; burst++) {
      parts.push(
        this.#noiseBurst(
          graph.sfxBus,
          at + burst * 0.045,
          recipe.noiseFilter,
          recipe.noiseHz * scaling.filterMul * pitch,
          recipe.noiseSweepToHz === null ? null : recipe.noiseSweepToHz * scaling.filterMul * pitch,
          recipe.noiseQ,
          recipe.noiseGain * scaling.gainMul * gainJitter * 0.7 ** burst,
          recipe.noiseDecay * scaling.decayMul,
          pitch,
        ),
      );
    }
    if (noiseOnly) return parts;
    parts.push(
      this.#tone(
        graph.sfxBus,
        at,
        recipe.thumpType,
        recipe.thumpHz * pitch,
        recipe.thumpEndHz * pitch,
        recipe.thumpGain * scaling.gainMul * gainJitter,
        recipe.thumpDecay * scaling.decayMul,
      ),
    );
    for (const partialHz of recipe.partialsHz) {
      parts.push(
        this.#tone(
          graph.sfxBus,
          at,
          'sine',
          partialHz * pitch,
          partialHz * pitch * 0.98,
          recipe.partialGain * scaling.gainMul,
          recipe.partialDecay * scaling.decayMul,
        ),
      );
    }
    return parts;
  }

  #mobSound(kind: string, at: number): VoicePart[] {
    const graph = this.#graph;
    if (!graph) return [];
    const dest = graph.sfxBus;
    const normalized = kind.toLowerCase();
    if (classifyMobKind(kind) === 'hostile') return this.#hostileGrowl(at, 0.2, 0.55, 74, 54);
    if (normalized.includes('pig')) {
      // Oink-ish: two short saw grunts through a lowpass.
      return [
        this.#tone(dest, at, 'sawtooth', 175, 92, 0.16, 0.13, 650),
        this.#tone(dest, at + 0.17, 'sawtooth', 160, 88, 0.13, 0.12, 650),
      ];
    }
    if (normalized.includes('cow')) return [this.#tone(dest, at, 'sawtooth', 145, 108, 0.13, 0.48, 520)];
    if (normalized.includes('sheep')) return [this.#tone(dest, at, 'square', 330, 262, 0.07, 0.34, 1100)];
    if (normalized.includes('chicken')) {
      return [
        this.#tone(dest, at, 'sine', 1250, 1650, 0.07, 0.09),
        this.#tone(dest, at + 0.13, 'sine', 1350, 1050, 0.06, 0.1),
      ];
    }
    // Generic passive chirp.
    const base = 620 + this.#random() * 240;
    return [this.#tone(dest, at, 'sine', base, base * 1.45, 0.09, 0.16)];
  }

  #hostileGrowl(at: number, gain: number, decay: number, fromHz: number, toHz: number): VoicePart[] {
    const graph = this.#graph;
    if (!graph) return [];
    return [
      this.#tone(graph.sfxBus, at, 'sawtooth', fromHz, toHz, gain, decay, 320),
      this.#tone(graph.sfxBus, at, 'sawtooth', fromHz * 1.06, toHz * 1.06, gain * 0.7, decay, 320),
      this.#noiseBurst(graph.sfxBus, at, 'lowpass', 420, null, 0.7, gain * 0.35, decay * 0.8),
    ];
  }

  #dayPhaseSound(phase: 'dawn' | 'day' | 'dusk' | 'night', at: number): VoicePart[] {
    const graph = this.#graph;
    if (!graph) return [];
    switch (phase) {
      case 'dawn':
        return [
          this.#tone(graph.sfxBus, at, 'sine', 2600, 3400, 0.045, 0.1),
          this.#tone(graph.sfxBus, at + 0.16, 'sine', 3000, 2450, 0.04, 0.12),
        ];
      case 'day':
        return this.#noteSequence(graph.sfxBus, at, [659.25, 783.99], 0.1, 0.06, 0.4);
      case 'dusk':
        return this.#noteSequence(graph.sfxBus, at, [659.25, 523.25], 0.12, 0.06, 0.45);
      case 'night':
        return [
          this.#tone(graph.sfxBus, at, 'sine', 392, 370, 0.05, 0.28),
          this.#tone(graph.sfxBus, at + 0.36, 'sine', 392, 349, 0.045, 0.34),
        ];
    }
  }

  #noteSequence(
    dest: AudioNodeLike,
    at: number,
    frequenciesHz: readonly number[],
    stepSeconds: number,
    gain: number,
    decay: number,
    type: OscillatorType = 'sine',
  ): VoicePart[] {
    return frequenciesHz.map((hz, index) => this.#tone(dest, at + index * stepSeconds, type, hz, hz, gain, decay));
  }

  // -- synth primitives -------------------------------------------------------

  #tone(
    dest: AudioNodeLike,
    at: number,
    type: OscillatorType,
    fromHz: number,
    toHz: number,
    peak: number,
    decay: number,
    lowpassHz: number | null = null,
    attack = 0.005,
    detuneCents = 0,
  ): VoicePart {
    const graph = this.#graph;
    if (!graph) return { endAt: at, sources: [], nodes: [] };
    const ctx = graph.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, fromHz), at);
    if (toHz !== fromHz) osc.frequency.exponentialRampToValueAtTime(Math.max(1, toHz), at + attack + decay);
    if (detuneCents !== 0) osc.detune.value = detuneCents;
    const gain = this.#envelopeGain(at, peak, attack, decay);
    const nodes: AudioNodeLike[] = [osc, gain];
    osc.connect(gain);
    if (lowpassHz !== null) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lowpassHz;
      gain.connect(filter);
      filter.connect(dest);
      nodes.push(filter);
    } else {
      gain.connect(dest);
    }
    const endAt = at + attack + decay + 0.05;
    osc.start(at);
    osc.stop(endAt);
    return { endAt, sources: [osc], nodes };
  }

  #noiseBurst(
    dest: AudioNodeLike,
    at: number,
    filterType: BiquadFilterType,
    hz: number,
    sweepToHz: number | null,
    q: number,
    peak: number,
    decay: number,
    playbackRate = 1,
  ): VoicePart {
    const graph = this.#graph;
    if (!graph) return { endAt: at, sources: [], nodes: [] };
    const ctx = graph.ctx;
    const source = ctx.createBufferSource();
    source.buffer = graph.noiseBuffer;
    source.playbackRate.value = playbackRate;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(clamp(hz, 30, 16000), at);
    if (sweepToHz !== null) {
      filter.frequency.exponentialRampToValueAtTime(clamp(sweepToHz, 30, 16000), at + decay);
    }
    filter.Q.value = q;
    const gain = this.#envelopeGain(at, peak, 0.004, decay);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    const endAt = at + decay + 0.05;
    // Random offset into the shared buffer so bursts never sound identical.
    source.start(at, this.#random() * 1.4);
    source.stop(endAt);
    return { endAt, sources: [source], nodes: [source, filter, gain] };
  }

  #envelopeGain(at: number, peak: number, attack: number, decay: number): GainLike {
    const ctx = this.#graph?.ctx;
    if (!ctx) throw new Error('envelopeGain requires a graph');
    const gain = ctx.createGain();
    const safePeak = Math.max(0.0001, peak);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(safePeak, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + Math.max(0.01, decay));
    return gain;
  }

  // -- voice bookkeeping --------------------------------------------------------

  #ensureSfxCapacity(priority: number): boolean {
    const graph = this.#graph;
    if (!graph) return false;
    this.#pruneVoices(this.#sfxVoices, graph.ctx.currentTime);
    if (this.#sfxVoices.length < MAX_SFX_VOICES) return true;
    if (priority <= 0) return false; // steps/cracks/clicks yield to real sounds
    const oldest = this.#sfxVoices.shift();
    if (oldest) this.#silenceVoice(oldest);
    return true;
  }

  #registerVoice(list: Voice[], parts: readonly VoicePart[]): void {
    const sources = parts.flatMap((part) => part.sources);
    if (sources.length === 0) return;
    list.push({
      endAt: Math.max(...parts.map((part) => part.endAt)),
      sources,
      nodes: parts.flatMap((part) => part.nodes),
    });
  }

  #pruneVoices(list: Voice[], now: number): void {
    for (let i = list.length - 1; i >= 0; i--) {
      const voice = list[i];
      if (voice && voice.endAt <= now) {
        list.splice(i, 1);
        for (const node of voice.nodes) {
          try {
            node.disconnect();
          } catch {
            // Already disconnected.
          }
        }
      }
    }
  }

  #silenceVoice(voice: Voice): void {
    for (const source of voice.sources) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    for (const node of voice.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }
}
