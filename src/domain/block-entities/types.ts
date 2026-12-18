import type { ItemStack } from '../inventory';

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
