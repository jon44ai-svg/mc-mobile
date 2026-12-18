import type { AudioGraph } from './graph';
import { tone, type VoicePart } from './synth';

/** Ambient wildlife voice parts (birds by day, crickets by night, bubbles underwater). */

export function birdVoice(graph: AudioGraph, random: () => number, gain: number, at: number): VoicePart[] {
  const base = 2400 + random() * 900;
  const parts = [
    tone(graph.ctx, graph.ambientBus, at, 'sine', base, base * 1.35, gain, 0.09),
    tone(graph.ctx, graph.ambientBus, at + 0.14, 'sine', base * 1.2, base * 0.92, gain * 0.85, 0.11),
  ];
  if (random() < 0.5)
    parts.push(tone(graph.ctx, graph.ambientBus, at + 0.32, 'sine', base, base * 1.28, gain * 0.7, 0.08));
  return parts;
}

export function cricketVoice(graph: AudioGraph, peak: number, at: number): VoicePart[] {
  const ctx = graph.ctx;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = 4200;
  const gain = ctx.createGain();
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
  return [{ endAt: at + 0.45, sources: [osc], nodes: [osc, gain] }];
}

export function bubbleVoice(graph: AudioGraph, random: () => number, at: number): VoicePart[] {
  const base = 260 + random() * 160;
  return [tone(graph.ctx, graph.ambientBus, at, 'sine', base, base * 2.3, 0.045, 0.22)];
}
