import { describe, expect, test } from 'vitest';

import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
} from '../src/infrastructure/audio/audio-types';
import { ProceduralAudio } from '../src/infrastructure/audio/procedural-audio';

class FakeParam implements AudioParamLike {
  value = 0;
  setValueAtTime(value: number): unknown {
    this.value = value;
    return this;
  }
  linearRampToValueAtTime(): unknown {
    return this;
  }
  exponentialRampToValueAtTime(): unknown {
    return this;
  }
  setTargetAtTime(value: number): unknown {
    this.value = value;
    return this;
  }
  cancelScheduledValues(): unknown {
    return this;
  }
}

/** One node shape satisfying gain/oscillator/biquad/source/compressor/delay. */
class FakeNode implements AudioNodeLike {
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly Q = new FakeParam();
  readonly playbackRate = new FakeParam();
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
  readonly delayTime = new FakeParam();
  buffer: AudioBufferLike | null = null;
  loop = false;
  starts = 0;
  connect(): unknown {
    return this;
  }
  disconnect(): void {}
  start(): void {
    this.starts++;
  }
  stop(): void {}
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = 'sine';
}

class FakeBiquad extends FakeNode {
  type: BiquadFilterType = 'lowpass';
}

class FakeContext implements AudioContextLike {
  readonly currentTime = 10;
  readonly sampleRate = 44100;
  readonly state = 'running';
  readonly destination = new FakeNode();
  readonly nodes: FakeNode[] = [];
  #make(): FakeNode {
    const node = new FakeNode();
    this.nodes.push(node);
    return node;
  }
  createGain(): FakeNode {
    return this.#make();
  }
  createOscillator(): FakeOscillator {
    const node = new FakeOscillator();
    this.nodes.push(node);
    return node;
  }
  createBiquadFilter(): FakeBiquad {
    const node = new FakeBiquad();
    this.nodes.push(node);
    return node;
  }
  createBuffer(_channels: number, length: number): AudioBufferLike {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource(): FakeNode {
    return this.#make();
  }
  createDynamicsCompressor(): FakeNode {
    return this.#make();
  }
  createDelay(): FakeNode {
    return this.#make();
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

function unlockedAudio(): { audio: ProceduralAudio; ctx: FakeContext } {
  const ctx = new FakeContext();
  const audio = new ProceduralAudio({
    contextFactory: () => ctx,
    random: () => 0.5,
    now: () => 1000,
    vibrate: () => undefined,
    timer: { setInterval: () => 0, clearInterval: () => undefined },
  });
  audio.unlock();
  return { audio, ctx };
}

const startedSources = (ctx: FakeContext): number => ctx.nodes.reduce((sum, node) => sum + node.starts, 0);

describe('splash audio', () => {
  test('entry splash starts noise + droplet voices; exit is quieter (fewer voices)', () => {
    const enter = unlockedAudio();
    const before = startedSources(enter.ctx);
    enter.audio.playSplash('enter', 1);
    const enterVoices = startedSources(enter.ctx) - before;
    expect(enterVoices).toBeGreaterThanOrEqual(4);

    const exit = unlockedAudio();
    const exitBefore = startedSources(exit.ctx);
    exit.audio.playSplash('exit', 1);
    const exitVoices = startedSources(exit.ctx) - exitBefore;
    expect(exitVoices).toBe(2);
    expect(exitVoices).toBeLessThan(enterVoices);
  });

  test('splashes are rate-limited and silent before unlock', () => {
    const locked = new ProceduralAudio({ contextFactory: () => null });
    locked.playSplash('enter', 1); // must not throw

    const { audio, ctx } = unlockedAudio();
    audio.playSplash('enter', 0.5);
    const afterFirst = startedSources(ctx);
    audio.playSplash('enter', 0.5); // same instant: rate limiter drops it
    expect(startedSources(ctx)).toBe(afterFirst);
  });
});
