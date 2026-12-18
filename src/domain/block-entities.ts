import { itemDef } from '../config/items';
import type { ItemStack } from './inventory';

/**
 * Sparse per-voxel state sidecar (Batch 1 enabler): the voxel grid stays
 * one byte per block; chest contents, furnace progress, door open state,
 * sign text, crop stage and fluid level live here keyed by position.
 * Pure domain, serialisable, validated on load — edited saves can never
 * inject unknown items or out-of-range values.
 */
export type BlockEntityState =
  | { readonly kind: 'chest'; slots: (ItemStack | null)[] }
  | {
      readonly kind: 'furnace';
      input: ItemStack | null;
      fuel: ItemStack | null;
      output: ItemStack | null;
      /** Seconds of smelt progress toward the current item. */
      progress: number;
      /** Seconds of burn remaining from the current fuel item. */
      burnLeft: number;
      burnTotal: number;
    }
  | { readonly kind: 'openable'; open: boolean }
  | { readonly kind: 'sign'; text: string }
  | { readonly kind: 'crop'; stage: number }
  | { readonly kind: 'fluid'; level: number; source: boolean };

export const CHEST_SLOTS = 27;
export const MAX_SIGN_CHARS = 120;
export const MAX_CROP_STAGE = 3;

export function entityKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseEntityKey(key: string): { x: number; y: number; z: number } | null {
  const parts = key.split(',');
  if (parts.length !== 3) return null;
  const nums = parts.map(Number);
  if (!nums.every((n) => Number.isInteger(n) && Math.abs(n) < 1_000_000)) return null;
  return { x: nums[0] ?? 0, y: nums[1] ?? 0, z: nums[2] ?? 0 };
}

function cleanStack(raw: unknown): ItemStack | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['itemId'] !== 'string' || !itemDef(r['itemId'])) return null;
  const count = typeof r['count'] === 'number' ? Math.floor(r['count']) : 0;
  if (!Number.isFinite(count) || count <= 0) return null;
  const def = itemDef(r['itemId']);
  const stack: ItemStack = { itemId: r['itemId'], count: Math.min(count, def?.stack ?? 64) };
  if (typeof r['durability'] === 'number' && Number.isFinite(r['durability']) && r['durability'] > 0) {
    stack.durability = r['durability'];
  }
  return stack;
}

const clampSeconds = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(3600, v)) : 0;

function cleanState(raw: unknown): BlockEntityState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  switch (r['kind']) {
    case 'chest': {
      const slots: (ItemStack | null)[] = Array.from({ length: CHEST_SLOTS }, () => null);
      if (Array.isArray(r['slots'])) {
        for (let i = 0; i < Math.min(CHEST_SLOTS, r['slots'].length); i++) slots[i] = cleanStack(r['slots'][i]);
      }
      return { kind: 'chest', slots };
    }
    case 'furnace': {
      return {
        kind: 'furnace',
        input: cleanStack(r['input']),
        fuel: cleanStack(r['fuel']),
        output: cleanStack(r['output']),
        progress: clampSeconds(r['progress']),
        burnLeft: clampSeconds(r['burnLeft']),
        burnTotal: clampSeconds(r['burnTotal']),
      };
    }
    case 'openable':
      return { kind: 'openable', open: r['open'] === true };
    case 'sign':
      return { kind: 'sign', text: typeof r['text'] === 'string' ? r['text'].slice(0, MAX_SIGN_CHARS) : '' };
    case 'crop': {
      const stage = typeof r['stage'] === 'number' ? Math.floor(r['stage']) : 0;
      return { kind: 'crop', stage: Math.max(0, Math.min(MAX_CROP_STAGE, stage)) };
    }
    case 'fluid': {
      const level = typeof r['level'] === 'number' ? Math.floor(r['level']) : 0;
      return { kind: 'fluid', level: Math.max(0, Math.min(7, level)), source: r['source'] === true };
    }
    default:
      return null;
  }
}

export class BlockEntities {
  readonly #map = new Map<string, BlockEntityState>();

  get size(): number {
    return this.#map.size;
  }

  get(x: number, y: number, z: number): BlockEntityState | undefined {
    return this.#map.get(entityKey(x, y, z));
  }

  set(x: number, y: number, z: number, state: BlockEntityState): void {
    this.#map.set(entityKey(x, y, z), state);
  }

  delete(x: number, y: number, z: number): boolean {
    return this.#map.delete(entityKey(x, y, z));
  }

  entries(): IterableIterator<[string, BlockEntityState]> {
    return this.#map.entries();
  }

  clear(): void {
    this.#map.clear();
  }

  serialize(): Record<string, BlockEntityState> {
    return Object.fromEntries(this.#map);
  }

  /** Replace contents from untrusted data; invalid entries are dropped. */
  load(raw: unknown): number {
    this.#map.clear();
    if (typeof raw !== 'object' || raw === null) return 0;
    let loaded = 0;
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (!parseEntityKey(key)) continue;
      const state = cleanState(value);
      if (!state) continue;
      this.#map.set(key, state);
      loaded++;
      if (loaded >= 200_000) break;
    }
    return loaded;
  }
}
