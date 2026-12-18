import { clamp, midiToFrequency } from './audio-math';
import { CHORD_SECONDS, LOOKAHEAD_SECONDS, SCHEDULER_INTERVAL_MS, type AudioTimerPort } from './audio-types';
import type { AudioGraph } from './graph';
import { chordAtBar, pentatonicNote, type AmbienceParams } from './music-recipes';
import { tone, type Voice, type VoicePart } from './synth';
import { pruneVoices, registerVoice } from './voices';
import { birdVoice, bubbleVoice, cricketVoice } from './wildlife';

export interface MusicSchedulerDeps {
  readonly graph: () => AudioGraph | null;
  readonly ambience: () => AmbienceParams;
  readonly random: () => number;
  readonly timer: AudioTimerPort;
  readonly musicVoices: Voice[];
  readonly sfxVoices: Voice[];
}

export interface MusicScheduler {
  start(): void;
  stop(): void;
  readonly running: boolean;
}

/** Generative pad/pluck/wildlife scheduling; closure state, no class. */
export function createMusicScheduler(deps: MusicSchedulerDeps): MusicScheduler {
  let handle: unknown = null;
  let barIndex = 0;
  let melodyDegree = 4;
  let nextChordAt = 0;
  let nextPluckAt = 0;
  let nextBirdAt = 0;
  let nextCricketAt = 0;
  let nextBubbleAt = 0;

  const register = (parts: readonly VoicePart[]): void => registerVoice(deps.musicVoices, parts);

  function schedulePad(graph: AudioGraph, at: number): void {
    const ctx = graph.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 480 + 420 * deps.ambience().daylight;
    filter.connect(graph.musicBus);
    const parts: VoicePart[] = [];
    for (const midi of chordAtBar(barIndex)) {
      const hz = midiToFrequency(midi);
      for (const detuneCents of [-4, 4]) {
        parts.push(tone(ctx, filter, at, 'triangle', hz, hz, 0.028, CHORD_SECONDS - 1.5, null, 2, detuneCents));
      }
    }
    const root = chordAtBar(barIndex)[0] ?? 57;
    const rootHz = midiToFrequency(root - 12);
    parts.push(tone(ctx, filter, at, 'sine', rootHz, rootHz, 0.02, CHORD_SECONDS - 1.5, null, 2));
    register([...parts, { endAt: at + CHORD_SECONDS + 1, sources: [], nodes: [filter] }]);
  }

  function schedulePluck(graph: AudioGraph, at: number): void {
    if (deps.random() < 0.38) return; // phrase rests
    melodyDegree = clamp(melodyDegree + Math.floor(deps.random() * 5) - 2, -5, 10);
    const hz = midiToFrequency(pentatonicNote(melodyDegree));
    const humanized = at + (deps.random() * 2 - 1) * 0.015;
    register([
      tone(graph.ctx, graph.musicBus, humanized, 'triangle', hz, hz, 0.11, 1.8),
      tone(graph.ctx, graph.musicBus, humanized, 'sine', hz * 2, hz * 2, 0.035, 1.1),
      tone(graph.ctx, graph.delaySend, humanized, 'triangle', hz, hz, 0.11, 1.8),
    ]);
  }

  function tick(): void {
    const graph = deps.graph();
    if (!graph) return;
    const now = graph.ctx.currentTime;
    pruneVoices(deps.sfxVoices, now);
    pruneVoices(deps.musicVoices, now);
    // After a suspended tab the ctx clock may have jumped; never burst-schedule.
    if (nextChordAt < now - 0.5) nextChordAt = now + 0.05;
    if (nextPluckAt < now - 0.5) nextPluckAt = now + 0.3;
    if (nextBirdAt < now - 0.5) nextBirdAt = now + 2;
    if (nextCricketAt < now - 0.5) nextCricketAt = now + 1;
    if (nextBubbleAt < now - 0.5) nextBubbleAt = now + 0.8;

    const ambience = deps.ambience();
    const horizon = now + LOOKAHEAD_SECONDS;
    while (nextChordAt < horizon) {
      schedulePad(graph, nextChordAt);
      barIndex += 1;
      nextChordAt += CHORD_SECONDS;
    }
    while (nextPluckAt < horizon) {
      schedulePluck(graph, nextPluckAt);
      nextPluckAt += (0.9 + deps.random() * 1.7) * ambience.pluckIntervalScale;
    }
    while (nextBirdAt < horizon) {
      if (ambience.birdGain > 0.004) register(birdVoice(graph, deps.random, ambience.birdGain, nextBirdAt));
      nextBirdAt += 4 + deps.random() * 8;
    }
    while (nextCricketAt < horizon) {
      if (ambience.cricketGain > 0.004) register(cricketVoice(graph, ambience.cricketGain, nextCricketAt));
      nextCricketAt += 0.9 + deps.random() * 1.4;
    }
    while (nextBubbleAt < horizon) {
      if (ambience.underwater) register(bubbleVoice(graph, deps.random, nextBubbleAt));
      nextBubbleAt += 0.7 + deps.random() * 1.8;
    }
  }

  return {
    get running() {
      return handle !== null;
    },
    start() {
      const graph = deps.graph();
      if (!graph || handle !== null) return;
      const now = graph.ctx.currentTime;
      nextChordAt = now + 0.05;
      nextPluckAt = now + 0.5;
      nextBirdAt = now + 2 + deps.random() * 6;
      nextCricketAt = now + 1;
      nextBubbleAt = now + 0.8;
      handle = deps.timer.setInterval(tick, SCHEDULER_INTERVAL_MS);
      tick();
    },
    stop() {
      if (handle === null) return;
      deps.timer.clearInterval(handle);
      handle = null;
    },
  };
}
