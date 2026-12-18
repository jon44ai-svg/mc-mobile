import { noteSequence, type VoiceDeps } from './event-voices';
import { classifyMobKind } from './sound-policy';
import { noiseBurst, tone, type VoicePart } from './synth';

/** Mob and day-phase voice parts. */

export function hostileGrowl(
  deps: VoiceDeps,
  at: number,
  gain: number,
  decay: number,
  fromHz: number,
  toHz: number,
): VoicePart[] {
  const { graph, random } = deps;
  return [
    tone(graph.ctx, graph.sfxBus, at, 'sawtooth', fromHz, toHz, gain, decay, 320),
    tone(graph.ctx, graph.sfxBus, at, 'sawtooth', fromHz * 1.06, toHz * 1.06, gain * 0.7, decay, 320),
    noiseBurst(
      graph.ctx,
      graph.noiseBuffer,
      random,
      graph.sfxBus,
      at,
      'lowpass',
      420,
      null,
      0.7,
      gain * 0.35,
      decay * 0.8,
    ),
  ];
}

export function mobSound(deps: VoiceDeps, kind: string, at: number): VoicePart[] {
  const { graph, random } = deps;
  const dest = graph.sfxBus;
  const t = (
    type: OscillatorType,
    from: number,
    to: number,
    gain: number,
    decay: number,
    lp: number | null = null,
    offset = 0,
  ): VoicePart => tone(graph.ctx, dest, at + offset, type, from, to, gain, decay, lp);
  if (classifyMobKind(kind) === 'hostile') return hostileGrowl(deps, at, 0.2, 0.55, 74, 54);
  const normalized = kind.toLowerCase();
  if (normalized.includes('pig'))
    return [t('sawtooth', 175, 92, 0.16, 0.13, 650), t('sawtooth', 160, 88, 0.13, 0.12, 650, 0.17)];
  if (normalized.includes('cow')) return [t('sawtooth', 145, 108, 0.13, 0.48, 520)];
  if (normalized.includes('sheep')) return [t('square', 330, 262, 0.07, 0.34, 1100)];
  if (normalized.includes('chicken'))
    return [t('sine', 1250, 1650, 0.07, 0.09), t('sine', 1350, 1050, 0.06, 0.1, null, 0.13)];
  const base = 620 + random() * 240;
  return [t('sine', base, base * 1.45, 0.09, 0.16)];
}

export function dayPhaseSound(deps: VoiceDeps, phase: 'dawn' | 'day' | 'dusk' | 'night', at: number): VoicePart[] {
  const { graph } = deps;
  const t = (from: number, to: number, gain: number, decay: number, offset = 0): VoicePart =>
    tone(graph.ctx, graph.sfxBus, at + offset, 'sine', from, to, gain, decay);
  switch (phase) {
    case 'dawn':
      return [t(2600, 3400, 0.045, 0.1), t(3000, 2450, 0.04, 0.12, 0.16)];
    case 'day':
      return noteSequence(deps, graph.sfxBus, at, [659.25, 783.99], 0.1, 0.06, 0.4);
    case 'dusk':
      return noteSequence(deps, graph.sfxBus, at, [659.25, 523.25], 0.12, 0.06, 0.45);
    case 'night':
      return [t(392, 370, 0.05, 0.28), t(392, 349, 0.045, 0.34, 0.36)];
  }
}
