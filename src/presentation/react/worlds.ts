// Shell world list/export-import barrel; saves behind IWorldStore, meta index is a reconciled cache.
export { decodeWorldExport, encodeWorldExport, parseWorldImport } from './worlds/import-export';
export type { ParsedWorldImport, WorldExport } from './worlds/import-export';
export {
  WORLD_PRESETS,
  WORLD_SIZES,
  WORLDS_INDEX_KEY,
  createWorldMeta,
  isWorldMeta,
  newWorldId,
  sanitizeWorldMeta,
} from './worlds/meta';
export type { NewWorldInput } from './worlds/meta';
export { WorldsRepository, createWorldsRepository } from './worlds/repository';
export type { WorldsRepositoryPort } from './worlds/repository';
// Compatibility re-exports: the duplicate shell-local store classes were
// removed; these are the surviving infrastructure adapters.
export { LocalStorageWorldStore, MemoryWorldStore } from '../../infrastructure/storage/world-store';
