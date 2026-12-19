import type { SaveSnapshot } from './types';

export interface MigrationPorts {
  /**
   * New base-terrain block id at a world position (genVersion terrain).
   * Required only to stamp a bounded dataRle world; without it that shape
   * reports not-migratable instead of guessing a base.
   */
  readonly baseBlockAt?: (x: number, y: number, z: number) => number;
  /** Receives one human-readable line per drop/clamp decision. */
  readonly log?: (message: string) => void;
}

export type MigrationSource =
  | 'streaming-chunk-edits'
  | 'bounded-data-rle'
  | 'bounded-edits'
  /** Legacy meta.size with chunkEdits v2 (v0.4.0 autosave): meta repair only. */
  | 'legacy-meta-current-edits'
  | 'already-current';

export interface MigrationReport {
  readonly fromSize: number;
  readonly source: MigrationSource;
  readonly keptEdits: number;
  /** Edits dropped for landing outside the +/-512 / 96-high extent. */
  readonly droppedEdits: number;
  readonly droppedChunks: number;
  readonly droppedEntities: number;
  readonly notes: readonly string[];
}

export type MigrationResult =
  | { readonly status: 'migrated'; readonly snapshot: SaveSnapshot; readonly report: MigrationReport }
  | { readonly status: 'already-current'; readonly snapshot: SaveSnapshot; readonly report: MigrationReport }
  | { readonly status: 'not-migratable'; readonly reason: string };
