import { withChecksum } from './checksum';
import { finishChunks, type EditAccumulator } from './migrate-edits';
import { migrateBedSpawn, migrateEntities, migratePlayer, type PositionOffset } from './migrate-positions';
import type { MigrationPorts, MigrationReport } from './migrate-types';
import {
  CHUNK_EDITS_VERSION,
  CURRENT_WORLD_HEIGHT,
  CURRENT_WORLD_SIZE,
  TERRAIN_GEN_VERSION,
  type ChunkEditsV2,
  type SaveSnapshot,
} from './types';

/** Assemble the migrated snapshot: shifted positions, upgraded meta/chunkEdits, fresh checksum. */
export function buildMigratedSnapshot(input: {
  readonly snapshot: SaveSnapshot;
  readonly acc: EditAccumulator;
  readonly offset: PositionOffset;
  readonly notes: string[];
}): { snapshot: SaveSnapshot; droppedEntities: number } {
  const { snapshot, acc, offset, notes } = input;
  const { meta } = snapshot;
  const { player, clamped } = migratePlayer(snapshot.player, offset);
  if (clamped) notes.push('player position clamped into the 1024 extent');
  const bedSpawn = migrateBedSpawn(snapshot.bedSpawn, offset);
  if (snapshot.bedSpawn !== undefined && bedSpawn === undefined) {
    notes.push('bed spawn outside the extent; dropped');
  }
  const { entities, dropped: droppedEntities } = migrateEntities(snapshot.entities, offset);
  const chunkEdits: ChunkEditsV2 = {
    version: CHUNK_EDITS_VERSION,
    genVersion: TERRAIN_GEN_VERSION,
    seed: meta.seed,
    preset: meta.preset,
    chunks: finishChunks(acc),
  };
  const { checksum: _old, edits: _edits, dataRle: _dataRle, bedSpawn: _bed, ...rest } = snapshot;
  const migrated = withChecksum({
    ...rest,
    meta: { ...meta, size: CURRENT_WORLD_SIZE, sizeY: CURRENT_WORLD_HEIGHT },
    player,
    ...(snapshot.entities !== undefined ? { entities } : {}),
    ...(bedSpawn !== undefined ? { bedSpawn } : {}),
    chunkEdits,
  });
  return { snapshot: migrated, droppedEntities };
}

/** Drops/clamps are never silent: one summary line plus one per note. */
export function logMigration(ports: MigrationPorts, report: MigrationReport): void {
  if (report.droppedEdits > 0 || report.droppedEntities > 0) {
    ports.log?.(
      `save migration (${report.source}, size ${report.fromSize} -> ${CURRENT_WORLD_SIZE}): ` +
        `kept ${report.keptEdits} edits, dropped ${report.droppedEdits} edits in ` +
        `${report.droppedChunks} chunks and ${report.droppedEntities} block-entities outside the extent`,
    );
  }
  for (const note of report.notes) ports.log?.(`save migration: ${note}`);
}
