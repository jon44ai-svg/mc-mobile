/**
 * Null adapter for `IAudioPort`: used before unlock in tests, when WebAudio
 * is unavailable, or when the player disables audio/haptics entirely.
 * Callers never branch on audio presence (LSP, same pattern as input adapters).
 */
import type { GameEvent, IAudioPort } from '../../domain/contracts';

export class NullAudio implements IAudioPort {
  unlock(): void {}
  setVolumes(_sfx: number, _music: number, _muted: boolean): void {}
  play(_event: GameEvent): void {}
  setAmbience(_dayFraction: number, _underwater: boolean): void {}
  pause(): void {}
  resume(): void {}
  dispose(): void {}
}
