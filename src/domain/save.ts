// Save codec barrel. Format/validation invariants live in ./save/*; see docs/DECISIONS.md (save quarantine).
export { base64UrlToBytes, bytesToBase64Url } from './save/base64';
export {
  backupSaveBeforeMigration,
  classifySave,
  discardSaveForFreshStart,
  preMigrationBackupKey,
  quarantineKey,
  quarantineSave,
} from './save/classify';
export type { SaveClassification, SaveExpectation, SaveInvalidReason } from './save/classify';
export {
  applySaveToWorld,
  decodeSave,
  encodeSave,
  exportCode,
  importCode,
  restoredDeadState,
  snapshotFromWorld,
} from './save/codec';
export { migrateSnapshot, needsMigration } from './save/migrate';
export type { MigrationPorts, MigrationReport, MigrationResult, MigrationSource } from './save/migrate';
export { decodeRle, encodeRle } from './save/rle';
export {
  ARMOR_SLOT_COUNT,
  CHUNK_EDITS_VERSION,
  CURRENT_WORLD_HEIGHT,
  CURRENT_WORLD_SIZE,
  DEFAULT_TIME_OF_DAY,
  EXPORT_PREFIX,
  HOTBAR_SLOT_COUNT,
  INVENTORY_SLOT_COUNT,
  LEGACY_WORLD_HEIGHT,
  LEGACY_WORLD_SIZES,
  MAX_EXPORT_CODE_CHARS,
  MAX_SAVE_CHARS,
  MAX_VITAL_POINTS,
  MIGRATION_Y_OFFSET,
  SAVE_VERSION,
  STREAMING_PRESET,
  TERRAIN_GEN_VERSION,
  WORLD_HALF_EXTENT,
  isLegacyWorldSize,
} from './save/types';
export type {
  ChunkEditChunk,
  ChunkEdits,
  ChunkEditsV1,
  ChunkEditsV2,
  ModePolicy,
  SaveMeta,
  SavePlayer,
  SaveSnapshot,
  SnapshotInput,
} from './save/types';
