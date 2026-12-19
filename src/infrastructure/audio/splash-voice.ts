import { clamp01 } from './audio-math';
import type { VoiceDeps } from './event-voices';
import { noiseBurst, tone, type VoicePart } from './synth';

/**
 * Water entry/exit splash: a bandpassed noise wash sweeping down,
 * plus a few droplet pings on entry. Intensity 0..1 comes from the
 * swim domain (vertical speed at the surface crossing).
 */
export function splashVoice(deps: VoiceDeps, kind: 'enter' | 'exit', intensity: number, at: number): VoicePart[] {
  const { graph } = deps;
  const strength = clamp01(Number.isFinite(intensity) ? intensity : 0);
  const peak = 0.06 + 0.3 * strength;
  const decay = 0.18 + 0.35 * strength;
  const parts: VoicePart[] = [
    noiseBurst(graph.ctx, graph.noiseBuffer, deps.random, graph.sfxBus, at, 'bandpass', 1400, 420, 0.8, peak, decay),
    noiseBurst(
      graph.ctx,
      graph.noiseBuffer,
      deps.random,
      graph.sfxBus,
      at + 0.03,
      'lowpass',
      900,
      300,
      0.7,
      peak * 0.6,
      decay * 0.8,
    ),
  ];
  if (kind === 'enter') {
    const droplets = 2 + Math.round(strength * 3);
    for (let i = 0; i < droplets; i++) {
      const fromHz = 900 + deps.random() * 900;
      parts.push(
        tone(
          graph.ctx,
          graph.sfxBus,
          at + 0.05 + i * 0.045,
          'sine',
          fromHz,
          fromHz * 0.55,
          0.03 + 0.04 * strength,
          0.09,
        ),
      );
    }
  }
  return parts;
}
