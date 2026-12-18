/** Summary shapes produced by summarizeLog. */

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
  /** Notable events in order (errors, world starts, lifecycle, failures). */
  readonly timeline: readonly string[];
}
