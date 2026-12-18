import { DAY_START_TIME, DEFAULT_MUSIC_VOLUME, DEFAULT_SFX_VOLUME } from '../../config/config';
import type { GameEvent, IAudioPort } from '../../domain/contracts';
import { clamp01 } from './audio-math';
import type { AudioContextLike, ProceduralAudioOptions } from './audio-types';
import { voiceEvent } from './event-dispatch';
import { rateLimitKey } from './event-voices';
import { applyAmbience, applyVolumes, disposeGraph, tryBuildGraph, type AudioGraph, type WindBed } from './graph';
import { ambienceParams, type AmbienceParams } from './music-recipes';
import { createMusicScheduler, type MusicScheduler } from './music-scheduler';
import { defaultContextFactory, defaultTimer, defaultVibrate } from './platform';
import { createHapticGate, createSoundRateLimiter, DEFAULT_RATE_LIMIT_MS, RATE_LIMIT_MS } from './sound-policy';
import { splashVoice } from './splash-voice';
import type { Voice } from './synth';
import { ensureSfxCapacity, registerVoice, silenceVoice } from './voices';
import { syncWindBed } from './wind';

/** Procedural WebAudio IAudioPort: zero assets, lazy context, terminal dispose. */
export class ProceduralAudio implements IAudioPort {
  readonly #contextFactory: () => AudioContextLike | null;
  readonly #random: () => number;
  readonly #now: () => number;
  readonly #maybeHaptic: (event: GameEvent, nowMs: number) => void;
  readonly #rateLimiter = createSoundRateLimiter();
  readonly #sfxVoices: Voice[] = [];
  readonly #musicVoices: Voice[] = [];
  readonly #scheduler: MusicScheduler;

  #graph: AudioGraph | null = null;
  #wind: WindBed | null = null;
  #disposed = false;
  #paused = false;
  #sfxVolume = DEFAULT_SFX_VOLUME;
  #musicVolume = DEFAULT_MUSIC_VOLUME;
  #muted = false;
  #ambience: AmbienceParams = ambienceParams(DAY_START_TIME, false);

  constructor(options: ProceduralAudioOptions = {}) {
    this.#contextFactory = options.contextFactory ?? defaultContextFactory;
    this.#random = options.random ?? Math.random;
    this.#now = options.now ?? (() => performance.now());
    this.#maybeHaptic = createHapticGate(options.vibrate ?? defaultVibrate, options.haptics ?? true);
    this.#scheduler = createMusicScheduler({
      graph: () => this.#graph,
      ambience: () => this.#ambience,
      random: this.#random,
      timer: options.timer ?? defaultTimer,
      musicVoices: this.#musicVoices,
      sfxVoices: this.#sfxVoices,
    });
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

  /** Create/resume the context; safe on every gesture, no-op after dispose. */
  unlock(): void {
    if (this.#disposed) return;
    if (!this.#graph) {
      const ctx = this.#contextFactory();
      if (!ctx) return;
      this.#graph = tryBuildGraph(ctx, this.#ambience, this.#random);
      if (!this.#graph) return;
      applyVolumes(this.#graph, this.#sfxVolume, this.#musicVolume, this.#muted);
      applyAmbience(this.#graph, this.#ambience, this.#wind);
    }
    void this.#graph.ctx.resume().catch(() => undefined);
    this.#syncLifecycle();
  }

  setVolumes(sfx: number, music: number, muted: boolean): void {
    if (this.#disposed) return;
    this.#sfxVolume = clamp01(sfx);
    this.#musicVolume = clamp01(music);
    this.#muted = muted;
    if (this.#graph) applyVolumes(this.#graph, this.#sfxVolume, this.#musicVolume, this.#muted);
    this.#syncLifecycle();
  }

  setAmbience(dayFraction: number, underwater: boolean): void {
    if (this.#disposed) return;
    this.#ambience = ambienceParams(dayFraction, underwater);
    if (this.#graph) applyAmbience(this.#graph, this.#ambience, this.#wind);
  }

  play(event: GameEvent): void {
    if (this.#disposed) return;
    const nowMs = this.#now();
    const interval = RATE_LIMIT_MS[event.type] ?? DEFAULT_RATE_LIMIT_MS;
    if (!this.#rateLimiter.tryAcquire(rateLimitKey(event), nowMs, interval)) return;
    this.#maybeHaptic(event, nowMs);
    const graph = this.#graph;
    if (!graph || this.#muted || this.#sfxVolume <= 0) return;
    const priority = event.type === 'hurt' || event.type === 'died' || event.type === 'objective' ? 2 : 1;
    const lowPriority = event.type === 'step' || event.type === 'block-crack' || event.type === 'ui-click';
    if (!ensureSfxCapacity(this.#sfxVoices, graph.ctx.currentTime, lowPriority ? 0 : priority)) return;
    registerVoice(this.#sfxVoices, voiceEvent({ graph, random: this.#random }, event, graph.ctx.currentTime));
  }

  /** Water splash; not a GameEvent yet, so the shell calls this directly. */
  playSplash(kind: 'enter' | 'exit', intensity: number): void {
    const graph = this.#graph;
    if (this.#disposed || !graph || this.#muted || this.#sfxVolume <= 0) return;
    if (!this.#rateLimiter.tryAcquire('splash', this.#now(), 120)) return;
    if (!ensureSfxCapacity(this.#sfxVoices, graph.ctx.currentTime, 1)) return;
    const deps = { graph, random: this.#random };
    registerVoice(this.#sfxVoices, splashVoice(deps, kind, intensity, graph.ctx.currentTime));
  }

  /** Halt music/ambience/wildlife; SFX still play so pause-menu clicks sound. */
  pause(): void {
    if (this.#disposed || this.#paused) return;
    this.#paused = true;
    this.#syncLifecycle();
    for (const voice of this.#musicVoices) silenceVoice(voice);
    this.#musicVoices.length = 0;
  }

  resume(): void {
    if (this.#disposed || !this.#paused) return;
    this.#paused = false;
    this.#syncLifecycle();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#scheduler.stop();
    this.#wind = syncWindBed(null, this.#ambience, this.#wind, false);
    for (const voice of [...this.#sfxVoices, ...this.#musicVoices]) silenceVoice(voice);
    this.#sfxVoices.length = 0;
    this.#musicVoices.length = 0;
    if (this.#graph) disposeGraph(this.#graph);
    this.#graph = null;
  }

  #syncLifecycle(): void {
    const audible = this.#graph !== null && !this.#muted && !this.#paused && this.#musicVolume > 0 && !this.#disposed;
    this.#wind = syncWindBed(this.#graph, this.#ambience, this.#wind, audible);
    if (audible) this.#scheduler.start();
    else this.#scheduler.stop();
  }
}
