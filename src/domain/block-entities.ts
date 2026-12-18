/**
 * Sparse per-voxel state sidecar: chest contents, furnace progress, door
 * state, sign text, crop stage, fluid level keyed by position. Validated
 * on load so edited saves cannot inject unknown items/out-of-range values.
 */
export * from './block-entities/store';
export * from './block-entities/types';
