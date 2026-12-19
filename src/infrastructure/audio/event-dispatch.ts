import type { GameEvent } from '../../domain/contracts';
import { clamp, HURT_AMOUNT_FULL_SCALE, LANDING_IMPACT_FULL_SCALE, scaledIntensity } from './audio-math';
import { materialOf, materialVoice, noteSequence, type VoiceDeps } from './event-voices';
import { mobDeathVoice, mobHitVoice } from './mob-hit-voices';
import { dayPhaseSound, mobSound } from './mob-voices';
import { classifyMobKind, crackScaling } from './sound-policy';
import { noiseBurst, tone, type VoicePart } from './synth';

/** GameEvent -> voice parts (exhaustive switch; new events fail to compile). */

export function voiceEvent(deps: VoiceDeps, event: GameEvent, at: number): VoicePart[] {
  const { graph } = deps;
  const t = (
    type: OscillatorType,
    from: number,
    to: number,
    gain: number,
    decay: number,
    offset = 0,
    lp: number | null = null,
  ): VoicePart => tone(graph.ctx, graph.sfxBus, at + offset, type, from, to, gain, decay, lp);
  const seq = (
    freqs: readonly number[],
    step: number,
    gain: number,
    decay: number,
    type: OscillatorType = 'sine',
  ): VoicePart[] => noteSequence(deps, graph.sfxBus, at, freqs, step, gain, decay, type);
  switch (event.type) {
    case 'block-broken':
      return materialVoice(deps, materialOf(event.blockId), 'break', at);
    case 'block-placed':
      return materialVoice(deps, materialOf(event.blockId), 'place', at);
    case 'block-crack':
      // The crack event carries no blockId, so ticks use the stone family.
      return materialVoice(deps, 'stone', 'break', at, crackScaling(event.progress), true);
    case 'step':
      return materialVoice(deps, materialOf(event.blockId), 'step', at);
    case 'jumped':
      return [
        noiseBurst(graph.ctx, graph.noiseBuffer, deps.random, graph.sfxBus, at, 'bandpass', 500, 1150, 1, 0.1, 0.18),
        t('sine', 300, 430, 0.035, 0.16),
      ];
    case 'landed': {
      const intensity = scaledIntensity(event.impact, LANDING_IMPACT_FULL_SCALE);
      return [
        t('sine', 92, 44, 0.08 + 0.5 * intensity, 0.14 + 0.12 * intensity),
        noiseBurst(
          graph.ctx,
          graph.noiseBuffer,
          deps.random,
          graph.sfxBus,
          at,
          'lowpass',
          520,
          null,
          0.7,
          0.05 + 0.3 * intensity,
          0.12,
        ),
      ];
    }
    case 'hurt':
      return [t('square', 160, 110, 0.16 + 0.14 * scaledIntensity(event.amount, HURT_AMOUNT_FULL_SCALE), 0.18)];
    case 'died':
      return [
        t('triangle', 392, 392, 0.2, 0.32),
        t('triangle', 294, 294, 0.2, 0.36, 0.22),
        t('triangle', 196, 98, 0.22, 0.7, 0.46),
        noiseBurst(graph.ctx, graph.noiseBuffer, deps.random, graph.sfxBus, at, 'lowpass', 700, null, 0.7, 0.14, 0.4),
      ];
    case 'respawned':
      return seq([523.25, 659.25, 783.99], 0.09, 0.1, 0.4);
    case 'item-gained':
      return seq([880, 1318.5], 0.07, 0.09 + 0.03 * clamp(event.count, 0, 4), 0.32);
    case 'crafted':
      return seq([659.25, 880, 1108.7], 0.08, 0.12, 0.42, 'triangle');
    case 'objective':
      return seq([523.25, 659.25, 783.99, 1046.5], 0.11, 0.14, 0.55, 'triangle');
    case 'saved':
      return seq([1046.5, 1568], 0.08, 0.06, 0.28);
    case 'save-failed':
      return seq([392, 311, 233], 0.12, 0.12, 0.4, 'square');
    case 'ui-click':
      return [t('triangle', 1000, 820, 0.07, 0.045)];
    case 'place-blocked':
      return [t('sine', 180, 120, 0.09, 0.12)];
    case 'mob-spawned':
      return [
        classifyMobKind(event.kind) === 'hostile'
          ? t('sawtooth', 98, 73, 0.08, 0.3, 0, 320)
          : t('sine', 500, 720, 0.05, 0.16),
      ];
    case 'mob-hit':
      return mobHitVoice(deps, { kind: event.kind, amount: event.amount, at });
    case 'mob-died':
      return mobDeathVoice(deps, event.kind, at);
    case 'mob-sound':
      return mobSound(deps, event.kind, at);
    case 'day-phase':
      return dayPhaseSound(deps, event.phase, at);
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}
