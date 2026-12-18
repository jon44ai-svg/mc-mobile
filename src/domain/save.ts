// Save codec barrel. Format/validation invariants live in ./save/*; see docs/DECISIONS.md (save quarantine).
export { base64UrlToBytes, bytesToBase64Url } from './save/base64';
export { classifySave, discardSaveForFreshStart, quarantineKey, quarantineSave } from './save/classify';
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
export { decodeRle, encodeRle } from './save/rle';
export {
  ARMOR_SLOT_COUNT,
  DEFAULT_TIME_OF_DAY,
  EXPORT_PREFIX,
  HOTBAR_SLOT_COUNT,
  INVENTORY_SLOT_COUNT,
  MAX_EXPORT_CODE_CHARS,
  MAX_SAVE_CHARS,
  MAX_VITAL_POINTS,
  SAVE_VERSION,
  STREAMING_PRESET,
  modePolicy,
  snapshotModePolicy,
} from './save/types';
export type { ChunkEdits, ModePolicy, SavePlayer, SaveSnapshot, SnapshotInput } from './save/types';
