import type { AudioGraph, WindBed } from './graph';
import type { AmbienceParams } from './music-recipes';

/** Looping filtered-noise wind bed with breathing LFOs. */

export function startWind(graph: AudioGraph, ambience: AmbienceParams): WindBed {
  const ctx = graph.ctx;
  const source = ctx.createBufferSource();
  source.buffer = graph.noiseBuffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = ambience.windFilterHz;
  filter.Q.value = 0.6;
  const gain = ctx.createGain();
  gain.gain.value = ambience.windGain;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(graph.ambientBus);

  // Slow LFOs wander the bandpass centre and level so wind breathes.
  const freqLfo = ctx.createOscillator();
  freqLfo.type = 'sine';
  freqLfo.frequency.value = 0.07;
  const freqDepth = ctx.createGain();
  freqDepth.gain.value = 170;
  freqLfo.connect(freqDepth);
  freqDepth.connect(filter.frequency);
  const gainLfo = ctx.createOscillator();
  gainLfo.type = 'sine';
  gainLfo.frequency.value = 0.045;
  const gainDepth = ctx.createGain();
  gainDepth.gain.value = 0.012;
  gainLfo.connect(gainDepth);
  gainDepth.connect(gain.gain);

  const now = ctx.currentTime;
  source.start(now);
  freqLfo.start(now);
  gainLfo.start(now);
  return {
    sources: [source, freqLfo, gainLfo],
    nodes: [source, filter, gain, freqLfo, freqDepth, gainLfo, gainDepth],
    filter,
    gain,
  };
}

export function stopWind(wind: WindBed): void {
  for (const source of wind.sources) {
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
  }
  for (const node of wind.nodes) {
    try {
      node.disconnect();
    } catch {
      // Already disconnected.
    }
  }
}

/** Start/stop the wind bed to match audibility; returns the live bed. */
export function syncWindBed(
  graph: AudioGraph | null,
  ambience: AmbienceParams,
  wind: WindBed | null,
  audible: boolean,
): WindBed | null {
  if (audible && graph) return wind ?? startWind(graph, ambience);
  if (wind) stopWind(wind);
  return null;
}
