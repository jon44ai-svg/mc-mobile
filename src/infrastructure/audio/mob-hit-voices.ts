import type { VoiceDeps } from './event-voices';
import { DEATH_VOICE, HIT_VOICE, MOB_HIT_AMOUNT_FULL_SCALE, MOB_HIT_MIN_INTENSITY } from './mob-hit-recipes';
import { hostileGrowl } from './mob-voices';
import { classifyMobKind } from './sound-policy';
import { noiseBurst, tone, type VoicePart } from './synth';

export interface MobHitVoiceInput {
  readonly kind: string;
  readonly amount: number;
  readonly at: number;
}

function mobYelp(deps: VoiceDeps, input: MobHitVoiceInput, intensity: number): VoicePart {
  const { graph } = deps;
  const v = HIT_VOICE;
  return classifyMobKind(input.kind) === 'hostile'
    ? tone(
        graph.ctx,
        graph.sfxBus,
        input.at,
        'sawtooth',
        v.hostileYelpFromHz,
        v.hostileYelpToHz,
        v.hostileYelpBaseGain + v.hostileYelpGainPerIntensity * intensity,
        v.hostileYelpDecay,
        v.hostileYelpLowpassHz,
      )
    : tone(
        graph.ctx,
        graph.sfxBus,
        input.at,
        'square',
        v.passiveYelpFromHz,
        v.passiveYelpToHz,
        v.passiveYelpBaseGain + v.passiveYelpGainPerIntensity * intensity,
        v.passiveYelpDecay,
        v.passiveYelpLowpassHz,
      );
}

/**
 * Landed-hit feedback, gain scaled by damage, so a hit reads even
 * when the mob is at the screen edge. Distinct from the ambient
 * mob-sound call and from the longer mob-death voice.
 */
export function mobHitVoice(deps: VoiceDeps, input: MobHitVoiceInput): VoicePart[] {
  const { graph, random } = deps;
  const dest = graph.sfxBus;
  const v = HIT_VOICE;
  const intensity = Math.min(1, Math.max(MOB_HIT_MIN_INTENSITY, input.amount / MOB_HIT_AMOUNT_FULL_SCALE));
  return [
    noiseBurst(
      graph.ctx,
      graph.noiseBuffer,
      random,
      dest,
      input.at,
      'bandpass',
      v.snapFromHz,
      v.snapToHz,
      v.snapQ,
      v.snapBaseGain + v.snapGainPerIntensity * intensity,
      v.snapDecay,
    ),
    tone(
      graph.ctx,
      dest,
      input.at,
      'sine',
      v.thumpFromHz,
      v.thumpToHz,
      v.thumpBaseGain + v.thumpGainPerIntensity * intensity,
      v.thumpDecay,
    ),
    mobYelp(deps, input, intensity),
  ];
}

/** Kill feedback: heavier thump under a longer falling mob call. */
export function mobDeathVoice(deps: VoiceDeps, kind: string, at: number): VoicePart[] {
  const { graph, random } = deps;
  const dest = graph.sfxBus;
  const v = DEATH_VOICE;
  const thump = [
    tone(graph.ctx, dest, at, 'sine', v.thumpFromHz, v.thumpToHz, v.thumpGain, v.thumpDecay),
    noiseBurst(
      graph.ctx,
      graph.noiseBuffer,
      random,
      dest,
      at,
      'lowpass',
      v.noiseLowpassHz,
      null,
      v.noiseQ,
      v.noiseGain,
      v.noiseDecay,
    ),
  ];
  if (classifyMobKind(kind) === 'hostile')
    return [
      ...thump,
      ...hostileGrowl(deps, at, v.hostileGrowlGain, v.hostileGrowlDecay, v.hostileGrowlFromHz, v.hostileGrowlToHz),
    ];
  return [
    ...thump,
    tone(graph.ctx, dest, at, 'sine', v.passiveCallFromHz, v.passiveCallToHz, v.passiveCallGain, v.passiveCallDecay),
    tone(
      graph.ctx,
      dest,
      at + v.passiveTailOffset,
      'sine',
      v.passiveTailFromHz,
      v.passiveTailToHz,
      v.passiveTailGain,
      v.passiveTailDecay,
    ),
  ];
}
