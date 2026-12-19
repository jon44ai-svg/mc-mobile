import type { StoredLogEvent } from '../../domain/logging';
import type { ChunkDeficitStats, LogSummary } from './analyze-types';

const TENTHS = 10;

/** fps sample stats for the summary; null when no samples were recorded. */
export function summarizeFpsSamples(samples: number[]): LogSummary['fps'] {
  // oxlint-disable-next-line unicorn/no-array-sort -- local scratch array
  samples.sort((a, b) => a - b);
  const min = samples[0];
  const median = samples[samples.length >> 1];
  const max = samples[samples.length - 1];
  return min === undefined || median === undefined || max === undefined
    ? null
    : { samples: samples.length, min, median, max };
}

/**
 * Accumulates rendered-vs-expected chunk deficit from v2 fps samples.
 * A sustained deficit while moving is the hole-chunk bug in numbers:
 * the render window expects chunks the mesher has not produced yet.
 */
export class ChunkDeficitTracker {
  #samples = 0;
  #deficitSamples = 0;
  #deficitTotal = 0;
  #worst: ChunkDeficitStats['worst'] = null;

  observe(event: StoredLogEvent): void {
    if (event.kind !== 'fps') return;
    const { chunksExpected, chunksRendered } = event;
    if (
      chunksExpected === undefined ||
      chunksRendered === undefined ||
      !Number.isFinite(chunksExpected) ||
      !Number.isFinite(chunksRendered)
    ) {
      return;
    }
    const deficit = chunksExpected - chunksRendered;
    this.#samples++;
    if (deficit <= 0) return;
    this.#deficitSamples++;
    this.#deficitTotal += deficit;
    if (this.#worst === null || deficit > this.#worst.deficit) {
      this.#worst = { t: event.t, pos: event.pos ?? null, chunksExpected, chunksRendered, deficit };
    }
  }

  /** Null when no sample carried both chunk counts (v1 logs). */
  stats(): ChunkDeficitStats | null {
    if (this.#samples === 0) return null;
    return {
      samples: this.#samples,
      deficitSamples: this.#deficitSamples,
      maxDeficit: this.#worst?.deficit ?? 0,
      meanDeficit: Math.round((this.#deficitTotal / this.#samples) * TENTHS) / TENTHS,
      worst: this.#worst,
    };
  }

  /** Timeline entry for the worst sample, or null when never short. */
  worstTimelineEntry(formatTimestamp: (t: number) => string): string | null {
    const worst = this.#worst;
    if (worst === null) return null;
    const pos = worst.pos ? ` at (${worst.pos.x}, ${worst.pos.y}, ${worst.pos.z})` : '';
    return (
      `[${formatTimestamp(worst.t)}] CHUNK DEFICIT${pos}: rendered ` +
      `${worst.chunksRendered}/${worst.chunksExpected} chunks (${worst.deficit} missing)`
    );
  }
}
