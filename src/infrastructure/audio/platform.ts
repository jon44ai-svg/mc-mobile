import type { AudioContextLike, AudioTimerPort } from './audio-types';

/** Platform seams: the only place audio touches globals. */

type AudioContextCtor = new () => AudioContextLike;

function contextCtor(): AudioContextCtor | null {
  const scope: Record<string, unknown> = globalThis;
  const ctor = scope['AudioContext'] ?? scope['webkitAudioContext'];
  // Seam cast: untyped global constructor, verified callable before use.
  return typeof ctor === 'function' ? (ctor as AudioContextCtor) : null;
}

export function defaultContextFactory(): AudioContextLike | null {
  const Ctor = contextCtor();
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export function defaultVibrate(pattern: readonly number[]): void {
  try {
    globalThis.navigator?.vibrate?.([...pattern]);
  } catch {
    // Blocked vibration is a silent no-op, never an error.
  }
}

export const defaultTimer: AudioTimerPort = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (handle) => {
    // Seam cast: handle came from setInterval above.
    globalThis.clearInterval(handle as ReturnType<typeof globalThis.setInterval>);
  },
};
