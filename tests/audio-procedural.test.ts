import { describe, expect, test } from 'vitest';

import { BLOCK, BLOCKS } from '../src/config/blocks';
import type { GameEvent, IAudioPort } from '../src/domain/contracts';
import { scaledIntensity } from '../src/infrastructure/audio/audio-math';
import { MAX_SFX_VOICES } from '../src/infrastructure/audio/audio-types';
import type {
  AudioBufferLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  AudioTimerPort,
  BiquadLike,
  BufferSourceLike,
  CompressorLike,
  DelayLike,
  GainLike,
  OscillatorLike,
} from '../src/infrastructure/audio/audio-types';
import { NullAudio } from '../src/infrastructure/audio/null-audio';
import { ProceduralAudio } from '../src/infrastructure/audio/procedural-audio';
import { MATERIAL_RECIPES, SOUND_MATERIALS } from '../src/infrastructure/audio/recipes';

// -- recording fake WebAudio -------------------------------------------------

interface ParamCall {
  readonly method: string;
  readonly value: number;
  readonly time: number;
}

class FakeParam implements AudioParamLike {
  value: number;
  readonly calls: ParamCall[] = [];

  constructor(value: number) {
    this.value = value;
  }

  setValueAtTime(value: number, time: number): unknown {
    this.calls.push({ method: 'setValueAtTime', value, time });
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value: number, time: number): unknown {
    this.calls.push({ method: 'linearRampToValueAtTime', value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number): unknown {
    this.calls.push({ method: 'exponentialRampToValueAtTime', value, time });
    return this;
  }

  setTargetAtTime(value: number, time: number): unknown {
    this.calls.push({ method: 'setTargetAtTime', value, time });
    this.value = value;
    return this;
  }

  cancelScheduledValues(time: number): unknown {
    this.calls.push({ method: 'cancelScheduledValues', value: 0, time });
    return this;
  }

  lastTarget(): number | undefined {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const call = this.calls[i];
      if (call?.method === 'setTargetAtTime') return call.value;
    }
    return undefined;
  }

  firstSetValue(): number | undefined {
    return this.calls.find((call) => call.method === 'setValueAtTime')?.value;
  }
}

class FakeNode implements AudioNodeLike {
  readonly connections: unknown[] = [];
  disconnectCount = 0;

  connect(destination: AudioNodeLike | AudioParamLike): unknown {
    this.connections.push(destination);
    return destination;
  }

  disconnect(): void {
    this.disconnectCount += 1;
  }
}

class FakeGain extends FakeNode implements GainLike {
  readonly gain = new FakeParam(1);
}

class FakeOscillator extends FakeNode implements OscillatorLike {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  startCount = 0;
  stopCount = 0;
  startedAt: number | null = null;
  stoppedAt: number | null = null;

  start(when = 0): void {
    this.startCount += 1;
    this.startedAt = when;
  }

  stop(when?: number): void {
    this.stopCount += 1;
    this.stoppedAt = when ?? null;
  }
}

class FakeBiquad extends FakeNode implements BiquadLike {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  readonly gain = new FakeParam(0);
}

class FakeBufferSource extends FakeNode implements BufferSourceLike {
  buffer: AudioBufferLike | null = null;
  loop = false;
  readonly playbackRate = new FakeParam(1);
  startCount = 0;
  stopCount = 0;
  startOffset: number | null = null;

  start(_when = 0, offset = 0): void {
    this.startCount += 1;
    this.startOffset = offset;
  }

  stop(): void {
    this.stopCount += 1;
  }
}

class FakeCompressor extends FakeNode implements CompressorLike {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);
}

class FakeDelay extends FakeNode implements DelayLike {
  readonly delayTime = new FakeParam(0);
}

class FakeBuffer implements AudioBufferLike {
  readonly #data: Float32Array;

  constructor(length: number) {
    this.#data = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.#data;
  }
}

class FakeContext implements AudioContextLike {
  currentTime = 0;
  readonly sampleRate = 48000;
  state = 'suspended';
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly oscillators: FakeOscillator[] = [];
  readonly filters: FakeBiquad[] = [];
  readonly sources: FakeBufferSource[] = [];
  readonly compressors: FakeCompressor[] = [];
  readonly delays: FakeDelay[] = [];
  readonly buffers: FakeBuffer[] = [];
  resumeCount = 0;
  closeCount = 0;

  createGain(): GainLike {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  createOscillator(): OscillatorLike {
    const osc = new FakeOscillator();
    this.oscillators.push(osc);
    return osc;
  }

  createBiquadFilter(): BiquadLike {
    const filter = new FakeBiquad();
    this.filters.push(filter);
    return filter;
  }

  createBuffer(_channels: number, length: number): AudioBufferLike {
    const buffer = new FakeBuffer(length);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource(): BufferSourceLike {
    const source = new FakeBufferSource();
    this.sources.push(source);
    return source;
  }

  createDynamicsCompressor(): CompressorLike {
    const compressor = new FakeCompressor();
    this.compressors.push(compressor);
    return compressor;
  }

  createDelay(): DelayLike {
    const delay = new FakeDelay();
    this.delays.push(delay);
    return delay;
  }

  resume(): Promise<void> {
    this.resumeCount += 1;
    this.state = 'running';
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closeCount += 1;
    this.state = 'closed';
    return Promise.resolve();
  }

  /** Graph nodes in creation order (see ProceduralAudio.#buildGraph). */
  get master(): FakeGain {
    return this.gains[0] as FakeGain;
  }

  get sfxBus(): FakeGain {
    return this.gains[1] as FakeGain;
  }

  get musicBus(): FakeGain {
    return this.gains[2] as FakeGain;
  }

  get sfxFilter(): FakeBiquad {
    return this.filters[0] as FakeBiquad;
  }

  get musicFilter(): FakeBiquad {
    return this.filters[1] as FakeBiquad;
  }

  get voiceCount(): number {
    return this.oscillators.length + this.sources.length;
  }

  oscStartFreqs(): number[] {
    return this.oscillators.map((osc) => osc.frequency.firstSetValue() ?? osc.frequency.value);
  }
}

class FakeTimer implements AudioTimerPort {
  readonly #callbacks = new Map<number, () => void>();
  #nextId = 1;

  setInterval(callback: () => void): unknown {
    const id = this.#nextId++;
    this.#callbacks.set(id, callback);
    return id;
  }

  clearInterval(handle: unknown): void {
    this.#callbacks.delete(handle as number);
  }

  get size(): number {
    return this.#callbacks.size;
  }

  tickAll(): void {
    for (const callback of Array.from(this.#callbacks.values())) callback();
  }
}

// -- harness -------------------------------------------------------------------

interface Harness {
  readonly audio: ProceduralAudio;
  readonly ctx: FakeContext;
  readonly timer: FakeTimer;
  readonly vibrations: (readonly number[])[];
  factoryCalls: number;
  advanceMs(ms: number): void;
  advanceCtx(seconds: number): void;
}

function makeHarness(options: { random?: () => number; haptics?: boolean } = {}): Harness {
  const ctx = new FakeContext();
  const timer = new FakeTimer();
  const vibrations: (readonly number[])[] = [];
  let nowMs = 0;
  let seed = 123456789;
  const lcg = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const harness: Harness = {
    audio: null as unknown as ProceduralAudio,
    ctx,
    timer,
    vibrations,
    factoryCalls: 0,
    advanceMs(ms: number) {
      nowMs += ms;
    },
    advanceCtx(seconds: number) {
      // Step the scheduler in small increments like a real interval would.
      const steps = Math.max(1, Math.round(seconds / 0.25));
      for (let i = 0; i < steps; i++) {
        ctx.currentTime += seconds / steps;
        timer.tickAll();
      }
    },
  };
  const audio = new ProceduralAudio({
    contextFactory: () => {
      harness.factoryCalls += 1;
      return ctx;
    },
    random: options.random ?? lcg,
    now: () => nowMs,
    vibrate: (pattern) => vibrations.push(pattern),
    timer,
    ...(options.haptics === undefined ? {} : { haptics: options.haptics }),
  });
  Object.assign(harness, { audio });
  return harness;
}

const breakStone: GameEvent = { type: 'block-broken', x: 0, y: 0, z: 0, blockId: BLOCK.stone };

// -- tests -----------------------------------------------------------------------

describe('NullAudio', () => {
  test('implements the port as silent no-ops', () => {
    const audio: IAudioPort = new NullAudio();
    expect(() => {
      audio.unlock();
      audio.setVolumes(1, 1, false);
      audio.play(breakStone);
      audio.setAmbience(0.5, false);
      audio.dispose();
      audio.dispose();
    }).not.toThrow();
  });
});

describe('ProceduralAudio lifecycle', () => {
  test('context is created lazily on unlock, not before', () => {
    const h = makeHarness();
    h.audio.setVolumes(0.8, 0.5, false);
    h.audio.setAmbience(0.4, false);
    h.audio.play(breakStone);
    expect(h.factoryCalls).toBe(0);
    expect(h.audio.isUnlocked).toBe(false);
    // Haptics are independent of the audio unlock.
    expect(h.vibrations).toEqual([[15]]);

    h.audio.unlock();
    expect(h.factoryCalls).toBe(1);
    expect(h.audio.isUnlocked).toBe(true);
    expect(h.ctx.resumeCount).toBe(1);
    // master -> compressor -> destination
    expect(h.ctx.compressors).toHaveLength(1);
    expect(h.ctx.master.connections).toContain(h.ctx.compressors[0]);
    expect(h.ctx.compressors[0]?.connections).toContain(h.ctx.destination);
    // Pre-unlock volumes were applied: sfx 0.8^2, music 0.5^2.
    expect(h.ctx.sfxBus.gain.lastTarget()).toBeCloseTo(0.64);
    expect(h.ctx.musicBus.gain.lastTarget()).toBeCloseTo(0.25);

    h.audio.unlock();
    expect(h.factoryCalls).toBe(1);
    expect(h.ctx.resumeCount).toBe(2);
  });

  test('unavailable WebAudio stays silent and retries on next unlock', () => {
    const ctx = new FakeContext();
    let available = false;
    const audio = new ProceduralAudio({
      contextFactory: () => (available ? ctx : null),
      timer: new FakeTimer(),
      vibrate: () => undefined,
    });
    expect(() => {
      audio.unlock();
      audio.play(breakStone);
    }).not.toThrow();
    expect(audio.isUnlocked).toBe(false);
    available = true;
    audio.unlock();
    expect(audio.isUnlocked).toBe(true);
    audio.dispose();
  });

  test('dispose is idempotent and terminal', () => {
    const h = makeHarness();
    h.audio.unlock();
    expect(h.timer.size).toBe(1);
    h.audio.dispose();
    expect(h.audio.isDisposed).toBe(true);
    expect(h.timer.size).toBe(0);
    expect(h.ctx.closeCount).toBe(1);
    const voices = h.ctx.voiceCount;
    h.audio.dispose();
    h.audio.unlock();
    h.audio.play(breakStone);
    h.audio.setVolumes(1, 1, false);
    h.audio.setAmbience(0.9, true);
    expect(h.ctx.closeCount).toBe(1);
    expect(h.factoryCalls).toBe(1);
    expect(h.ctx.voiceCount).toBe(voices);
  });
});

describe('ProceduralAudio volumes and mute', () => {
  test('defaults, clamping, mute stops scheduler/wind, unmute restarts', () => {
    const h = makeHarness();
    h.audio.unlock();
    expect(h.ctx.sfxBus.gain.lastTarget()).toBeCloseTo(1);
    expect(h.ctx.musicBus.gain.lastTarget()).toBeCloseTo(0.36);
    expect(h.ctx.master.gain.lastTarget()).toBeCloseTo(0.9);
    expect(h.timer.size).toBe(1);
    const wind = h.ctx.sources.find((source) => source.loop);
    expect(wind?.startCount).toBe(1);

    h.audio.setVolumes(2, -1, false);
    expect(h.ctx.sfxBus.gain.lastTarget()).toBeCloseTo(1);
    expect(h.ctx.musicBus.gain.lastTarget()).toBeCloseTo(0);
    // Music at 0 stops the scheduler and wind bed (battery), sfx still work.
    expect(h.timer.size).toBe(0);
    expect(wind?.stopCount).toBeGreaterThan(0);
    const before = h.ctx.voiceCount;
    h.audio.play(breakStone);
    expect(h.ctx.voiceCount).toBeGreaterThan(before);

    h.audio.setVolumes(1, 0.6, true);
    expect(h.ctx.master.gain.lastTarget()).toBe(0);
    expect(h.timer.size).toBe(0);
    const mutedVoices = h.ctx.voiceCount;
    h.advanceMs(100);
    h.audio.play({ type: 'block-placed', x: 0, y: 0, z: 0, blockId: BLOCK.planks });
    expect(h.ctx.voiceCount).toBe(mutedVoices); // silent while muted…

    h.audio.setVolumes(1, 0.6, false);
    expect(h.ctx.master.gain.lastTarget()).toBeCloseTo(0.9);
    expect(h.timer.size).toBe(1); // …and music resumes on unmute
    expect(h.ctx.sources.filter((source) => source.loop).length).toBeGreaterThan(1);
  });

  test('sfx volume 0 silences effects but not haptics', () => {
    const h = makeHarness();
    h.audio.unlock();
    h.audio.setVolumes(0, 0.6, false);
    const before = h.ctx.voiceCount;
    h.audio.play(breakStone);
    expect(h.ctx.voiceCount).toBe(before);
    expect(h.vibrations).toEqual([[15]]);
  });
});

describe('ProceduralAudio event voicing', () => {
  test('every GameEvent type produces sound', () => {
    const events: GameEvent[] = [
      { type: 'block-broken', x: 0, y: 0, z: 0, blockId: BLOCK.grass },
      { type: 'block-placed', x: 0, y: 0, z: 0, blockId: BLOCK.planks },
      { type: 'block-crack', progress: 0.5 },
      { type: 'item-gained', itemId: 'apple', count: 1 },
      { type: 'crafted', itemId: 'block:planks', count: 4 },
      { type: 'landed', impact: 0.8 },
      { type: 'jumped' },
      { type: 'step', blockId: BLOCK.sand },
      { type: 'hurt', amount: 2, cause: 'fall' },
      { type: 'died', cause: 'fall' },
      { type: 'respawned' },
      { type: 'mob-spawned', kind: 'pig' },
      { type: 'mob-hit', kind: 'zombie', amount: 5 },
      { type: 'mob-hit', kind: 'pig', amount: 2 },
      { type: 'mob-died', kind: 'zombie' },
      { type: 'mob-sound', kind: 'pig' },
      { type: 'day-phase', phase: 'dawn' },
      { type: 'objective', id: 'break-5', text: 'Break 5 blocks' },
      { type: 'ui-click' },
      { type: 'saved' },
    ];
    const h = makeHarness();
    h.audio.unlock();
    for (const event of events) {
      h.advanceMs(2000);
      const before = h.ctx.voiceCount;
      h.audio.play(event);
      expect(h.ctx.voiceCount).toBeGreaterThan(before);
    }
    // Every oscillator was started; all but the long-lived wind LFOs
    // (0.07/0.045 Hz, stopped with the wind bed) were given a stop.
    for (const osc of h.ctx.oscillators) expect(osc.startCount).toBe(1);
    for (const osc of h.ctx.oscillators.filter((o) => o.frequency.value > 1)) {
      expect(osc.stopCount).toBeGreaterThanOrEqual(1);
    }
  });

  test('every material breaks/places/steps with its recipe filter', () => {
    const h = makeHarness({ random: () => 0.5 }); // jitter factor exactly 1
    h.audio.unlock();
    const blockIdByMaterial = new Map<string, number>();
    for (const [id, def] of Object.entries(BLOCKS)) {
      if (!blockIdByMaterial.has(def.sound)) blockIdByMaterial.set(def.sound, Number(id));
    }
    for (const material of SOUND_MATERIALS) {
      const blockId = blockIdByMaterial.get(material) as number;
      const recipe = MATERIAL_RECIPES[material];
      for (const event of [
        { type: 'block-broken', x: 0, y: 0, z: 0, blockId } as GameEvent,
        { type: 'block-placed', x: 0, y: 0, z: 0, blockId } as GameEvent,
        { type: 'step', blockId } as GameEvent,
      ]) {
        h.advanceMs(2000);
        h.ctx.currentTime += 2; // let prior voices end so the cap never yields a step
        const filtersBefore = h.ctx.filters.length;
        const sourcesBefore = h.ctx.sources.length;
        h.audio.play(event);
        expect(h.ctx.sources.length).toBeGreaterThan(sourcesBefore);
        const noiseFilter = h.ctx.filters[filtersBefore] as FakeBiquad;
        expect(noiseFilter.type).toBe(recipe.noiseFilter);
        expect(noiseFilter.Q.value).toBeCloseTo(recipe.noiseQ);
      }
    }
    // Glass break rings its partials; dirt crumbles in two bursts.
    h.advanceMs(2000);
    const oscsBefore = h.ctx.oscillators.length;
    h.audio.play({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: BLOCK.glass });
    expect(h.ctx.oscillators.length - oscsBefore).toBeGreaterThanOrEqual(4);
    h.advanceMs(2000);
    const sourcesBefore = h.ctx.sources.length;
    h.audio.play({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: BLOCK.dirt });
    expect(h.ctx.sources.length - sourcesBefore).toBe(2);
  });

  test('unknown block id falls back to stone; mob kinds voice by temperament', () => {
    const h = makeHarness({ random: () => 0.5 });
    h.audio.unlock();
    h.audio.play({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: 999 });
    const noiseFilter = h.ctx.filters.at(-1) as FakeBiquad;
    expect(noiseFilter.type).toBe(MATERIAL_RECIPES.stone.noiseFilter);

    h.advanceMs(2000);
    let before = h.ctx.oscillators.length;
    h.audio.play({ type: 'mob-sound', kind: 'zombie' });
    const growl = h.ctx.oscillators.slice(before);
    expect(growl.some((osc) => osc.type === 'sawtooth' && (osc.frequency.firstSetValue() ?? 999) < 120)).toBe(true);

    h.advanceMs(2000);
    before = h.ctx.oscillators.length;
    h.audio.play({ type: 'mob-sound', kind: 'pig' });
    const oinks = h.ctx.oscillators.slice(before);
    expect(oinks).toHaveLength(2);
    expect(oinks.every((osc) => osc.type === 'sawtooth')).toBe(true);

    h.advanceMs(2000);
    before = h.ctx.oscillators.length;
    h.audio.play({ type: 'mob-sound', kind: 'mystery-blob' });
    const chirp = h.ctx.oscillators.slice(before);
    expect(chirp[0]?.type).toBe('sine');
    expect(chirp[0]?.frequency.firstSetValue()).toBeGreaterThan(400);
  });

  test('pitch jitter varies repeated breaks within ±6%', () => {
    const h = makeHarness();
    h.audio.unlock();
    const thumpFreqs: number[] = [];
    for (let i = 0; i < 6; i++) {
      h.advanceMs(200);
      const before = h.ctx.oscillators.length;
      h.audio.play(breakStone);
      const thump = h.ctx.oscillators[before] as FakeOscillator;
      thumpFreqs.push(thump.frequency.firstSetValue() as number);
    }
    expect(new Set(thumpFreqs).size).toBeGreaterThan(1);
    for (const freq of thumpFreqs) {
      expect(freq).toBeGreaterThan(320 * 0.93);
      expect(freq).toBeLessThan(320 * 1.07);
    }
  });

  test('scaledIntensity squashes normalized and physical payloads', () => {
    expect(scaledIntensity(0, 14)).toBe(0);
    expect(scaledIntensity(0.5, 14)).toBe(0.5);
    expect(scaledIntensity(7, 14)).toBe(0.5);
    expect(scaledIntensity(99, 14)).toBe(1);
    expect(scaledIntensity(Number.NaN, 14)).toBe(0);
  });
});

describe('ProceduralAudio rate limiting and voice cap', () => {
  test('identical sounds are rate-limited, different materials are not', () => {
    const h = makeHarness();
    h.audio.unlock();
    h.audio.play(breakStone);
    const afterFirst = h.ctx.voiceCount;
    h.audio.play(breakStone); // same instant: suppressed
    expect(h.ctx.voiceCount).toBe(afterFirst);
    h.audio.play({ type: 'block-broken', x: 0, y: 0, z: 0, blockId: BLOCK.planks });
    expect(h.ctx.voiceCount).toBeGreaterThan(afterFirst);
    h.advanceMs(60);
    const before = h.ctx.voiceCount;
    h.audio.play(breakStone);
    expect(h.ctx.voiceCount).toBeGreaterThan(before);
  });

  test('crack ticks and ui clicks have their own limits', () => {
    const h = makeHarness();
    h.audio.unlock();
    h.audio.play({ type: 'block-crack', progress: 0.2 });
    const afterCrack = h.ctx.voiceCount;
    h.advanceMs(30);
    h.audio.play({ type: 'block-crack', progress: 0.4 });
    expect(h.ctx.voiceCount).toBe(afterCrack);
    h.advanceMs(50);
    h.audio.play({ type: 'block-crack', progress: 0.6 });
    expect(h.ctx.voiceCount).toBeGreaterThan(afterCrack);
  });

  test('voice cap: low priority yields, high priority steals oldest', () => {
    const h = makeHarness();
    h.audio.unlock();
    // ctx.currentTime never advances, so voices never prune.
    for (let i = 0; i < MAX_SFX_VOICES + 4; i++) {
      h.advanceMs(60);
      h.audio.play(breakStone);
    }
    const capped = h.ctx.voiceCount;
    h.advanceMs(500);
    h.audio.play({ type: 'step', blockId: BLOCK.grass });
    expect(h.ctx.voiceCount).toBe(capped); // step yields at the cap
    h.audio.play({ type: 'hurt', amount: 1, cause: 'mob' });
    expect(h.ctx.voiceCount).toBeGreaterThan(capped); // hurt steals a voice
    const disconnects = [...h.ctx.oscillators, ...h.ctx.sources, ...h.ctx.gains].reduce(
      (sum, node) => sum + node.disconnectCount,
      0,
    );
    expect(disconnects).toBeGreaterThan(0);
  });
});

describe('ProceduralAudio haptics', () => {
  test('patterns, throttle, hurt bypass and hard-landing gate', () => {
    const h = makeHarness();
    h.audio.unlock();
    h.audio.play(breakStone);
    expect(h.vibrations).toEqual([[15]]);
    h.advanceMs(10);
    h.audio.play({ type: 'block-placed', x: 0, y: 0, z: 0, blockId: BLOCK.planks });
    expect(h.vibrations).toHaveLength(1); // throttled (<60ms)
    h.advanceMs(90);
    h.audio.play({ type: 'block-placed', x: 0, y: 0, z: 0, blockId: BLOCK.planks });
    expect(h.vibrations.at(-1)).toEqual([8]);
    h.advanceMs(10);
    h.audio.play({ type: 'hurt', amount: 1, cause: 'mob' });
    expect(h.vibrations.at(-1)).toEqual([40, 30, 40]); // hurt bypasses throttle
    h.advanceMs(190);
    h.audio.play({ type: 'hurt', amount: 1, cause: 'mob' });
    expect(h.vibrations.filter((p) => p.length === 3)).toHaveLength(1); // own gate
    h.advanceMs(300);
    h.audio.play({ type: 'landed', impact: 0.2 });
    expect(h.vibrations.at(-1)).not.toEqual([30]); // soft landing: no buzz
    h.advanceMs(300);
    h.audio.play({ type: 'landed', impact: 12 });
    expect(h.vibrations.at(-1)).toEqual([30]);
    h.advanceMs(300);
    h.audio.play({ type: 'objective', id: 'x', text: 'x' });
    expect(h.vibrations.at(-1)).toEqual([12, 40, 12]);
  });

  test('haptics can be disabled at construction', () => {
    const h = makeHarness({ haptics: false });
    h.audio.unlock();
    h.audio.play(breakStone);
    expect(h.vibrations).toHaveLength(0);
  });
});

describe('generative music and ambience', () => {
  test('unlock starts wind bed, pad chord and delay send; chords advance', () => {
    const h = makeHarness({ random: () => 0.5 });
    h.audio.unlock();
    const wind = h.ctx.sources.find((source) => source.loop);
    expect(wind?.startCount).toBe(1);
    expect(h.ctx.delays).toHaveLength(1);
    expect(h.ctx.delays[0]?.delayTime.value).toBeCloseTo(0.38);
    // First pad: Am tones (220/261.6/329.6 Hz, detuned pairs) + root.
    const freqs = h.ctx.oscStartFreqs();
    expect(freqs.some((f) => Math.abs(f - 220) < 1)).toBe(true);
    expect(freqs.some((f) => Math.abs(f - 329.63) < 1)).toBe(true);
    const oscsAfterFirstChord = h.ctx.oscillators.length;

    h.advanceCtx(9);
    expect(h.ctx.oscillators.length).toBeGreaterThan(oscsAfterFirstChord);
    // Second chord is F: 174.6 Hz root tone appears.
    expect(h.ctx.oscStartFreqs().some((f) => Math.abs(f - 174.61) < 1)).toBe(true);
    expect(h.timer.size).toBe(1); // still exactly one scheduler
  });

  test('scheduler does not burst after a long suspended-tab clock jump', () => {
    const h = makeHarness({ random: () => 0.5 });
    h.audio.unlock();
    const before = h.ctx.oscillators.length;
    h.ctx.currentTime += 3600;
    h.timer.tickAll();
    // One chord + at most a pluck/bird, not an hour of notes.
    expect(h.ctx.oscillators.length - before).toBeLessThan(20);
  });

  test('birds by day, crickets by night, neither underwater', () => {
    const day = makeHarness({ random: () => 0.5 });
    day.audio.setAmbience(0.4, false);
    day.audio.unlock();
    day.advanceCtx(30);
    expect(day.ctx.oscStartFreqs().some((f) => f > 2000 && f < 4000)).toBe(true);
    expect(day.ctx.oscStartFreqs().some((f) => f === 4200)).toBe(false);

    const night = makeHarness({ random: () => 0.5 });
    night.audio.setAmbience(0.95, false);
    night.audio.unlock();
    night.advanceCtx(30);
    expect(night.ctx.oscStartFreqs().some((f) => f === 4200)).toBe(true);
    expect(night.ctx.oscStartFreqs().some((f) => f > 2000 && f < 4000)).toBe(false);

    const under = makeHarness({ random: () => 0.5 });
    under.audio.setAmbience(0.4, true);
    under.audio.unlock();
    under.advanceCtx(30);
    expect(under.ctx.oscStartFreqs().some((f) => f >= 2000)).toBe(false);
    expect(under.ctx.sfxFilter.frequency.lastTarget()).toBe(400);
    expect(under.ctx.musicFilter.frequency.lastTarget()).toBe(400);
  });

  test('setAmbience ramps bus filters and wind live', () => {
    const h = makeHarness({ random: () => 0.5 });
    h.audio.unlock();
    expect(h.ctx.sfxFilter.frequency.lastTarget()).toBeGreaterThan(10000);
    h.audio.setAmbience(0.4, true);
    expect(h.ctx.sfxFilter.frequency.lastTarget()).toBe(400);
    expect(h.ctx.musicFilter.frequency.lastTarget()).toBe(400);
    h.audio.setAmbience(0.95, false);
    expect(h.ctx.sfxFilter.frequency.lastTarget()).toBeGreaterThan(10000);
    expect(h.ctx.musicFilter.frequency.lastTarget()).toBeLessThan(18000);
  });
});

describe('ProceduralAudio pause/resume', () => {
  test('pause stops scheduler and wind, SFX still play, resume restarts', () => {
    const h = makeHarness();
    h.audio.unlock();
    expect(h.timer.size).toBe(1);
    h.audio.pause();
    expect(h.audio.isPaused).toBe(true);
    expect(h.timer.size).toBe(0);
    const voices = h.ctx.voiceCount;
    h.audio.play({ type: 'ui-click' });
    expect(h.ctx.voiceCount).toBeGreaterThan(voices);
    h.audio.pause();
    expect(h.timer.size).toBe(0);
    h.audio.resume();
    expect(h.audio.isPaused).toBe(false);
    expect(h.timer.size).toBe(1);
    h.audio.dispose();
  });

  test('pause before unlock keeps music off until resume; dispose wins', () => {
    const h = makeHarness();
    h.audio.pause();
    h.audio.unlock();
    expect(h.timer.size).toBe(0);
    h.audio.setVolumes(1, 1, false);
    expect(h.timer.size).toBe(0);
    h.audio.resume();
    expect(h.timer.size).toBe(1);
    h.audio.pause();
    h.audio.dispose();
    h.audio.resume();
    expect(h.timer.size).toBe(0);
  });

  test('NullAudio pause/resume are no-ops', () => {
    const audio = new NullAudio();
    expect(() => {
      audio.pause();
      audio.resume();
    }).not.toThrow();
  });
});
