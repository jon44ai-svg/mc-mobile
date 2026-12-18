import { blockDef, type SoundMaterial } from '../../config/blocks';
import type { GameEvent } from '../../domain/contracts';
import { jitterFactor } from './audio-math';
import type { AudioNodeLike } from './audio-types';
import type { AudioGraph } from './graph';
import { MATERIAL_RECIPES } from './material-recipes';
import { ACTION_SCALING, type ActionScaling, type MaterialAction } from './sound-policy';
import { noiseBurst, tone, type VoicePart } from './synth';

/** Event -> voice parts. Pure given graph + random; the engine owns state. */

export interface VoiceDeps {
  readonly graph: AudioGraph;
  readonly random: () => number;
}

export function materialOf(blockId: number): SoundMaterial {
  return blockDef(blockId)?.sound ?? 'stone';
}

export function rateLimitKey(event: GameEvent): string {
  switch (event.type) {
    case 'block-broken':
    case 'block-placed':
    case 'step':
      return `${event.type}:${materialOf(event.blockId)}`;
    case 'mob-sound':
    case 'mob-spawned':
    case 'mob-died':
      return `${event.type}:${event.kind.toLowerCase()}`;
    default:
      return event.type;
  }
}

export function noteSequence(
  deps: VoiceDeps,
  dest: AudioNodeLike,
  at: number,
  frequenciesHz: readonly number[],
  stepSeconds: number,
  gain: number,
  decay: number,
  type: OscillatorType = 'sine',
): VoicePart[] {
  return frequenciesHz.map((hz, index) =>
    tone(deps.graph.ctx, dest, at + index * stepSeconds, type, hz, hz, gain, decay),
  );
}

export function materialVoice(
  deps: VoiceDeps,
  material: SoundMaterial,
  action: MaterialAction,
  at: number,
  scaling: ActionScaling = ACTION_SCALING[action],
  noiseOnly = false,
): VoicePart[] {
  const { graph, random } = deps;
  const recipe = MATERIAL_RECIPES[material];
  const pitch = jitterFactor(random(), 0.06) * scaling.pitchMul;
  const gainJitter = jitterFactor(random(), 0.1);
  const parts: VoicePart[] = [];
  for (let burst = 0; burst < recipe.burstCount; burst++) {
    parts.push(
      noiseBurst(
        graph.ctx,
        graph.noiseBuffer,
        random,
        graph.sfxBus,
        at + burst * 0.045,
        recipe.noiseFilter,
        recipe.noiseHz * scaling.filterMul * pitch,
        recipe.noiseSweepToHz === null ? null : recipe.noiseSweepToHz * scaling.filterMul * pitch,
        recipe.noiseQ,
        recipe.noiseGain * scaling.gainMul * gainJitter * 0.7 ** burst,
        recipe.noiseDecaySeconds * scaling.decayMul,
        pitch,
      ),
    );
  }
  if (noiseOnly) return parts;
  parts.push(
    tone(
      graph.ctx,
      graph.sfxBus,
      at,
      recipe.thumpType,
      recipe.thumpHz * pitch,
      recipe.thumpEndHz * pitch,
      recipe.thumpGain * scaling.gainMul * gainJitter,
      recipe.thumpDecaySeconds * scaling.decayMul,
    ),
  );
  for (const partialHz of recipe.partialsHz) {
    parts.push(
      tone(
        graph.ctx,
        graph.sfxBus,
        at,
        'sine',
        partialHz * pitch,
        partialHz * pitch * 0.98,
        recipe.partialGain * scaling.gainMul,
        recipe.partialDecaySeconds * scaling.decayMul,
      ),
    );
  }
  return parts;
}
