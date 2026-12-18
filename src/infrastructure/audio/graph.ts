import { computeBusGains } from './audio-math';
import type { AudioBufferLike, AudioContextLike, AudioNodeLike, BiquadLike, GainLike } from './audio-types';
import type { AmbienceParams } from './music-recipes';
import type { Stoppable } from './synth';

/**
 * Graph: sfx bus -> sfx lowpass -> master -> compressor -> destination;
 * music/ambient buses -> music lowpass -> master. Lowpasses close to
 * 400 Hz underwater (ambienceParams owns the frequencies).
 */
export interface AudioGraph {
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

export interface WindBed {
  readonly sources: readonly Stoppable[];
  readonly nodes: readonly AudioNodeLike[];
  readonly filter: BiquadLike;
  readonly gain: GainLike;
}

export function buildGraph(ctx: AudioContextLike, ambience: AmbienceParams, random: () => number): AudioGraph {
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
  sfxFilter.frequency.value = ambience.sfxFilterHz;
  sfxFilter.connect(master);
  const sfxBus = ctx.createGain();
  sfxBus.connect(sfxFilter);

  const musicFilter = ctx.createBiquadFilter();
  musicFilter.type = 'lowpass';
  musicFilter.frequency.value = ambience.musicFilterHz;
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
  for (let i = 0; i < channel.length; i++) channel[i] = random() * 2 - 1;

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

export function applyVolumes(graph: AudioGraph, sfx: number, music: number, muted: boolean): void {
  const gains = computeBusGains(sfx, music, muted);
  const now = graph.ctx.currentTime;
  graph.master.gain.setTargetAtTime(gains.master, now, 0.03);
  graph.sfxBus.gain.setTargetAtTime(gains.sfx, now, 0.03);
  graph.musicBus.gain.setTargetAtTime(gains.music, now, 0.03);
}

export function applyAmbience(graph: AudioGraph, ambience: AmbienceParams, wind: WindBed | null): void {
  const now = graph.ctx.currentTime;
  graph.sfxFilter.frequency.setTargetAtTime(ambience.sfxFilterHz, now, 0.05);
  graph.musicFilter.frequency.setTargetAtTime(ambience.musicFilterHz, now, 0.05);
  if (wind) {
    wind.filter.frequency.setTargetAtTime(ambience.windFilterHz, now, 0.2);
    wind.gain.gain.setTargetAtTime(ambience.windGain, now, 0.2);
  }
}

export function tryBuildGraph(
  ctx: AudioContextLike,
  ambience: AmbienceParams,
  random: () => number,
): AudioGraph | null {
  try {
    return buildGraph(ctx, ambience, random);
  } catch {
    return null;
  }
}

export function disposeGraph(graph: AudioGraph): void {
  for (const node of graph.nodes) {
    try {
      node.disconnect();
    } catch {
      // Already disconnected; dispose must never throw.
    }
  }
  void graph.ctx.close().catch(() => undefined);
}
