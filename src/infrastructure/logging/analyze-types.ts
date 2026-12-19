export interface ActionStats {
  readonly action: string;
  readonly attempts: number;
  readonly successes: number;
  /** outcome → count, excluding 'success'/'started'. */
  readonly failures: Readonly<Record<string, number>>;
  /** True when the action was attempted but never once succeeded. */
  readonly neverTriggered: boolean;
}

export interface ErrorCluster {
  readonly source: string;
  readonly message: string;
  readonly count: number;
  readonly firstT: number;
  readonly lastT: number;
}

/** Rendered-vs-expected chunk deficit from v2 fps samples (hole-chunk signal). */
export interface ChunkDeficitStats {
  /** fps samples carrying both chunk counts. */
  readonly samples: number;
  /** Samples where rendered < expected. */
  readonly deficitSamples: number;
  readonly maxDeficit: number;
  readonly meanDeficit: number;
  /** The single worst sample, for the timeline; null when never short. */
  readonly worst: {
    readonly t: number;
    readonly pos: { readonly x: number; readonly y: number; readonly z: number } | null;
    readonly chunksExpected: number;
    readonly chunksRendered: number;
    readonly deficit: number;
  } | null;
}

export interface LogSummary {
  readonly appVersion: string;
  readonly sessionId: string;
  readonly sessionStartedAt: string;
  readonly exportedAt: string;
  readonly eventCount: number;
  readonly droppedCount: number;
  readonly durationMs: number;
  readonly device: string | null;
  readonly backend: string | null;
  readonly worlds: readonly string[];
  readonly actions: readonly ActionStats[];
  readonly errors: readonly ErrorCluster[];
  readonly errorTotal: number;
  readonly saves: { readonly success: number; readonly failure: number };
  readonly loads: { readonly success: number; readonly fresh: number; readonly failure: number };
  readonly fps: {
    readonly samples: number;
    readonly min: number;
    readonly median: number;
    readonly max: number;
  } | null;
  /** Null for v1 logs / sessions without chunk-count samples. */
  readonly chunks: ChunkDeficitStats | null;
  /** Notable events in order (errors, world starts, lifecycle, failures). */
  readonly timeline: readonly string[];
}
