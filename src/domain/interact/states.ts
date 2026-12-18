import { CHEST_SLOTS, type BlockEntities, type BlockEntityState } from '../block-entities';

export const DEFAULT_SIGN_TEXT = '';

export type ChestState = Extract<BlockEntityState, { kind: 'chest' }>;
export type FurnaceState = Extract<BlockEntityState, { kind: 'furnace' }>;
export type OpenableState = Extract<BlockEntityState, { kind: 'openable' }>;
export type SignState = Extract<BlockEntityState, { kind: 'sign' }>;

export function emptyChest(): ChestState {
  return { kind: 'chest', slots: Array.from({ length: CHEST_SLOTS }, () => null) };
}

export function emptyFurnace(): FurnaceState {
  return { kind: 'furnace', input: null, fuel: null, output: null, progress: 0, burnLeft: 0, burnTotal: 0 };
}

export function ensureChest(entities: BlockEntities, x: number, y: number, z: number): ChestState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'chest') {
    // Defensive: a hand-edited in-memory state may be short/long.
    if (existing.slots.length !== CHEST_SLOTS) {
      existing.slots = Array.from({ length: CHEST_SLOTS }, (_, i) => existing.slots[i] ?? null);
    }
    return existing;
  }
  const state = emptyChest();
  entities.set(x, y, z, state);
  return state;
}

export function ensureFurnace(entities: BlockEntities, x: number, y: number, z: number): FurnaceState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'furnace') return existing;
  const state = emptyFurnace();
  entities.set(x, y, z, state);
  return state;
}

export function ensureOpenable(entities: BlockEntities, x: number, y: number, z: number): OpenableState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'openable') return existing;
  const state: OpenableState = { kind: 'openable', open: false };
  entities.set(x, y, z, state);
  return state;
}

export function ensureSign(entities: BlockEntities, x: number, y: number, z: number): SignState {
  const existing = entities.get(x, y, z);
  if (existing?.kind === 'sign') return existing;
  const state: SignState = { kind: 'sign', text: DEFAULT_SIGN_TEXT };
  entities.set(x, y, z, state);
  return state;
}
