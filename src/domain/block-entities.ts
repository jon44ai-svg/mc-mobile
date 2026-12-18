/** Sparse per-voxel state sidecar, validated on load against edited saves. */
export { BlockEntities } from './block-entities/store';
export {
  type BlockEntityState,
  CHEST_SLOTS,
  entityKey,
  MAX_CROP_STAGE,
  MAX_SIGN_CHARS,
  parseEntityKey,
} from './block-entities/types';
