import { clamp } from './audio-math';
import {
  type AudioBufferLike,
  type AudioContextLike,
  type AudioNodeLike,
  type BufferSourceLike,
  type GainLike,
  type OscillatorLike,
} from './audio-types';

/** Synth primitives: build one voice part; bookkeeping tracks/stops voices. */

export type Stoppable = OscillatorLike | BufferSourceLike;

export interface VoicePart {
  readonly endAt: number;
  readonly sources: Stoppable[];
  readonly nodes: AudioNodeLike[];
}

export interface Voice {
  readonly endAt: number;
  readonly sources: readonly Stoppable[];
  readonly nodes: readonly AudioNodeLike[];
}

function envelopeGain(ctx: AudioContextLike, at: number, peak: number, attack: number, decay: number): GainLike {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(Math.max(0.0001, peak), at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + Math.max(0.01, decay));
  return gain;
}

export function tone(
  ctx: AudioContextLike,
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
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(1, fromHz), at);
  if (toHz !== fromHz) osc.frequency.exponentialRampToValueAtTime(Math.max(1, toHz), at + attack + decay);
  if (detuneCents !== 0) osc.detune.value = detuneCents;
  const gain = envelopeGain(ctx, at, peak, attack, decay);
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

export function noiseBurst(
  ctx: AudioContextLike,
  noiseBuffer: AudioBufferLike,
  random: () => number,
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
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.playbackRate.value = playbackRate;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(clamp(hz, 30, 16000), at);
  if (sweepToHz !== null) filter.frequency.exponentialRampToValueAtTime(clamp(sweepToHz, 30, 16000), at + decay);
  filter.Q.value = q;
  const gain = envelopeGain(ctx, at, peak, 0.004, decay);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  const endAt = at + decay + 0.05;
  // Random offset into the shared buffer so bursts never sound identical.
  source.start(at, random() * 1.4);
  source.stop(endAt);
  return { endAt, sources: [source], nodes: [source, filter, gain] };
}
