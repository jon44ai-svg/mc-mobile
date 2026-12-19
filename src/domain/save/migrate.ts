import {
  convertBoundedEdits,
  migrateStreamingEdits,
  newAccumulator,
  stampBoundedData,
  type EditAccumulator,
} from './migrate-edits';
import { buildMigratedSnapshot, logMigration } from './migrate-finish';
import type { PositionOffset } from './migrate-positions';
import type { MigrationPorts, MigrationReport, MigrationResult, MigrationSource } from './migrate-types';
import {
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
 * snapshot is never mutated; callers quarantine/persist the result.
 */

export type { MigrationPorts, MigrationReport, MigrationResult, MigrationSource } from './migrate-types';

export function needsMigration(snapshot: SaveSnapshot): boolean {
  return isLegacyWorldSize(snapshot.meta.size) || snapshot.chunkEdits?.version === 1;
}

interface VoxelMigration {
  readonly source: MigrationSource;
  readonly bounded: boolean;
  readonly droppedChunks: number;
}

type VoxelOutcome = VoxelMigration | { readonly error: string };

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
  return { source: 'bounded-data-rle', bounded: true, droppedChunks: 0 };
}

function migrateVoxels(input: {
  readonly snapshot: SaveSnapshot;
  readonly ports: MigrationPorts;
  readonly acc: EditAccumulator;
  readonly notes: string[];
}): VoxelOutcome {
  const { snapshot, ports, acc, notes } = input;
  if (snapshot.chunkEdits?.version === 1) {
    const { droppedChunks } = migrateStreamingEdits(snapshot, acc);
    if (snapshot.dataRle !== undefined || snapshot.edits !== undefined) {
      notes.push('legacy dataRle/edits present alongside chunkEdits; chunkEdits kept, the rest dropped');
    }
    return { source: 'streaming-chunk-edits', bounded: false, droppedChunks };
  }
  if (snapshot.dataRle !== undefined) return migrateBoundedData(snapshot, ports, acc);
  if (snapshot.edits !== undefined) {
    if (!isLegacyWorldSize(snapshot.meta.size)) {
      return { error: `bounded edits world of size ${snapshot.meta.size} is not a legacy bounded world` };
    }
    convertBoundedEdits(snapshot, acc);
    return { source: 'bounded-edits', bounded: true, droppedChunks: 0 };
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

  const half = meta.size >> 1;
  const offset: PositionOffset = {
    x: voxels.bounded ? -half : 0,
    y: MIGRATION_Y_OFFSET,
    z: voxels.bounded ? -half : 0,
  };
  const built = buildMigratedSnapshot({ snapshot, acc, offset, notes });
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
