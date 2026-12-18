import { MAX_SFX_VOICES, type AudioNodeLike } from './audio-types';
import type { Stoppable, Voice, VoicePart } from './synth';

/** Voice registry: register, prune finished, silence, enforce the SFX cap. */

export function registerVoice(list: Voice[], parts: readonly VoicePart[]): void {
  const sources = parts.flatMap((part) => part.sources);
  if (sources.length === 0) return;
  list.push({
    endAt: Math.max(...parts.map((part) => part.endAt)),
    sources,
    nodes: parts.flatMap((part) => part.nodes),
  });
}

function tryStop(source: Stoppable): void {
  try {
    source.stop();
  } catch {
    // Already stopped.
  }
}

function tryDisconnect(node: AudioNodeLike): void {
  try {
    node.disconnect();
  } catch {
    // Already disconnected.
  }
}

export function silenceVoice(voice: Voice): void {
  voice.sources.forEach(tryStop);
  voice.nodes.forEach(tryDisconnect);
}

export function pruneVoices(list: Voice[], now: number): void {
  for (let i = list.length - 1; i >= 0; i--) {
    const voice = list[i];
    if (voice && voice.endAt <= now) {
      list.splice(i, 1);
      voice.nodes.forEach(tryDisconnect);
    }
  }
}

/** Voice cap: low-priority sounds yield; others steal the oldest voice. */
export function ensureSfxCapacity(list: Voice[], now: number, priority: number): boolean {
  pruneVoices(list, now);
  if (list.length < MAX_SFX_VOICES) return true;
  if (priority <= 0) return false;
  const oldest = list.shift();
  if (oldest) silenceVoice(oldest);
  return true;
}
