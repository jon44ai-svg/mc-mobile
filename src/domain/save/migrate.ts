import {
  convertBoundedEdits,
  keepCurrentEdits,
  migrateStreamingEdits,
  newAccumulator,
  stampBoundedData,
  type EditAccumulator,
} from './migrate-edits';
import { buildMigratedSnapshot, logMigration } from './migrate-finish';
import type { PositionOffset } from './migrate-positions';
import type { MigrationPorts, MigrationReport, MigrationResult, MigrationSource } from './migrate-types';
import {
  CHUNK_EDITS_VERSION,
  CURRENT_WORLD_SIZE,
  LEGACY_WORLD_HEIGHT,
  MIGRATION_Y_OFFSET,
  isLegacyWorldSize,
  type SaveSnapshot,
} from './types';

/**
 * Save migration to the 1024x96x1024 extent (world-size wave, 2026-12-19).
 * Streaming chunkEdits v1 keep xz with y += 18; bounded 48/72/96x40 worlds
 * stamp centred (x - size/2, y + 18, z - size/2) diffed against the new
 * base terrain. Player/bed/block-entities shift with their voxels, meta
 * becomes size 1024 / sizeY 96, chunkEdits becomes v2 + genVersion, and
 * anything landing outside +/-512 drops counted + logged. The original
 * snapshot is never mutated; callers back up the original, then persist.
 *
 * Recovery shape (v0.4.1): legacy meta.size + chunkEdits v2, written by a
 * v0.4.0 autosave whose shell meta never adopted the migrated size. The
 * voxels/positions are already in 1024x96 coordinates, so only the meta
 * is repaired — re-shifting would corrupt the world a second time.
 */

export type { MigrationPorts, MigrationReport, MigrationResult, MigrationSource } from './migrate-types';

export function needsMigration(snapshot: SaveSnapshot): boolean {
  // Legacy size covers both true legacy payloads and the v0.4.0 broken
  // shape (legacy size + chunkEdits v2, meta repair only).
  return isLegacyWorldSize(snapshot.meta.size) || snapshot.chunkEdits?.version === 1;
}

interface VoxelMigration {
  readonly source: MigrationSource;
  readonly offset: PositionOffset;
  readonly droppedChunks: number;
}

type VoxelOutcome = VoxelMigration | { readonly error: string };

/** Bounded worlds stamp centred: x/z shift by -size/2, y by the height raise. */
function boundedOffset(size: number): PositionOffset {
  const half = size >> 1;
  return { x: -half, y: MIGRATION_Y_OFFSET, z: -half };
}

function migrateBoundedData(snapshot: SaveSnapshot, ports: MigrationPorts, acc: EditAccumulator): VoxelOutcome {
  const { size } = snapshot.meta;
  if (!isLegacyWorldSize(size)) {
    return { error: `dataRle world of size ${size} is not a legacy bounded world` };
  }
  if (ports.baseBlockAt === undefined) {
    return { error: 'bounded dataRle stamp needs a new-base terrain sampler' };
  }
  if (!stampBoundedData(snapshot, ports.baseBlockAt, acc)) {
    return { error: `voxel data does not match ${size}x${LEGACY_WORLD_HEIGHT}x${size}` };
  }
  return { source: 'bounded-data-rle', offset: boundedOffset(size), droppedChunks: 0 };
}

function migrateChunkEdits(snapshot: SaveSnapshot, acc: EditAccumulator, notes: string[]): VoxelOutcome | null {
  const version = snapshot.chunkEdits?.version;
  const isRepair = version === CHUNK_EDITS_VERSION && isLegacyWorldSize(snapshot.meta.size);
  if (version !== 1 && !isRepair) return null;
  const { droppedChunks } = isRepair ? keepCurrentEdits(snapshot, acc) : migrateStreamingEdits(snapshot, acc);
  if (snapshot.dataRle !== undefined || snapshot.edits !== undefined) {
    notes.push('legacy dataRle/edits present alongside chunkEdits; chunkEdits kept, the rest dropped');
  }
  if (isRepair) {
    notes.push('recovered save with legacy meta size and current chunkEdits; meta repaired, voxels untouched');
    return { source: 'legacy-meta-current-edits', offset: { x: 0, y: 0, z: 0 }, droppedChunks };
  }
  return { source: 'streaming-chunk-edits', offset: { x: 0, y: MIGRATION_Y_OFFSET, z: 0 }, droppedChunks };
}

function migrateVoxels(input: {
  readonly snapshot: SaveSnapshot;
  readonly ports: MigrationPorts;
  readonly acc: EditAccumulator;
  readonly notes: string[];
}): VoxelOutcome {
  const { snapshot, ports, acc, notes } = input;
  const chunked = migrateChunkEdits(snapshot, acc, notes);
  if (chunked !== null) return chunked;
  if (snapshot.dataRle !== undefined) return migrateBoundedData(snapshot, ports, acc);
  if (snapshot.edits !== undefined) {
    if (!isLegacyWorldSize(snapshot.meta.size)) {
      return { error: `bounded edits world of size ${snapshot.meta.size} is not a legacy bounded world` };
    }
    convertBoundedEdits(snapshot, acc);
    return { source: 'bounded-edits', offset: boundedOffset(snapshot.meta.size), droppedChunks: 0 };
  }
  return { error: 'save has no voxel payload to migrate' };
}

export function migrateSnapshot(snapshot: SaveSnapshot, ports: MigrationPorts = {}): MigrationResult {
  const { meta } = snapshot;
  if (!needsMigration(snapshot)) {
    if (meta.size !== CURRENT_WORLD_SIZE) {
      return { status: 'not-migratable', reason: `unsupported world size ${meta.size}` };
    }
    const report: MigrationReport = {
      fromSize: meta.size,
      source: 'already-current',
      keptEdits: 0,
      droppedEdits: 0,
      droppedChunks: 0,
      droppedEntities: 0,
      notes: [],
    };
    return { status: 'already-current', snapshot, report };
  }

  const notes: string[] = [];
  const acc = newAccumulator();
  const voxels = migrateVoxels({ snapshot, ports, acc, notes });
  if ('error' in voxels) return { status: 'not-migratable', reason: voxels.error };

  const built = buildMigratedSnapshot({ snapshot, acc, offset: voxels.offset, notes });
  const report: MigrationReport = {
    fromSize: meta.size,
    source: voxels.source,
    keptEdits: acc.kept,
    droppedEdits: acc.dropped,
    droppedChunks: voxels.droppedChunks,
    droppedEntities: built.droppedEntities,
    notes,
  };
  logMigration(ports, report);
  return { status: 'migrated', snapshot: built.snapshot, report };
}
