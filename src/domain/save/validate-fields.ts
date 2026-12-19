import type { WorldPreset } from '../../application/ports';
import { isKnownBlockId } from '../../config/blocks';
import { itemDef } from '../../config/items';
import { Inventory, type ItemStack } from '../inventory';
import {
  ARMOR_SLOT_COUNT,
  HOTBAR_SLOT_COUNT,
  INVENTORY_SLOT_COUNT,
  MAX_BOUNDED_EDITS,
  CURRENT_WORLD_SIZE,
  PITCH_LIMIT_RADIANS,
  type SaveMeta,
  type SavePlayer,
} from './types';

const PRESETS: ReadonlySet<string> = new Set(['normal', 'flat', 'island', 'mountains']);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function validateMeta(value: unknown): SaveMeta | null {
  if (!isRecord(value)) return null;
  const { id, name, seed, size, sizeY, preset, mode, createdAt, updatedAt } = value;
  if (typeof id !== 'string' || id.length === 0) return null;
  if (typeof name !== 'string') return null;
  if (finiteNumber(seed) === null) return null;
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0 || size > CURRENT_WORLD_SIZE) return null;
  // sizeY is absent in legacy metas, 96 once migrated; a malformed one is
  // dropped rather than quarantining an otherwise valid save.
  const validSizeY =
    typeof sizeY === 'number' && Number.isInteger(sizeY) && sizeY > 0 && sizeY <= CURRENT_WORLD_SIZE
      ? sizeY
      : undefined;
  if (typeof preset !== 'string' || !PRESETS.has(preset)) return null;
  if (mode !== 'creative' && mode !== 'survival') return null;
  if (finiteNumber(createdAt) === null || finiteNumber(updatedAt) === null) return null;
  return {
    id,
    name,
    seed: Math.floor(seed as number),
    size,
    ...(validSizeY !== undefined ? { sizeY: validSizeY } : {}),
    preset: preset as WorldPreset,
    mode,
    createdAt: createdAt as number,
    updatedAt: updatedAt as number,
  };
}

export function validatePlayer(value: unknown): SavePlayer | null {
  if (!isRecord(value) || !isRecord(value['pos'])) return null;
  const x = finiteNumber(value['pos']['x']);
  const y = finiteNumber(value['pos']['y']);
  const z = finiteNumber(value['pos']['z']);
  const yaw = finiteNumber(value['yaw']);
  const pitch = finiteNumber(value['pitch']);
  if (x === null || y === null || z === null || yaw === null || pitch === null) return null;
  return { pos: { x, y, z }, yaw, pitch: clamp(pitch, -PITCH_LIMIT_RADIANS, PITCH_LIMIT_RADIANS) };
}

export function validateHotbar(value: unknown): (string | null)[] {
  const hotbar: (string | null)[] = Array.isArray(value)
    ? value.slice(0, HOTBAR_SLOT_COUNT).map((entry) => (typeof entry === 'string' && itemDef(entry) ? entry : null))
    : [];
  while (hotbar.length < HOTBAR_SLOT_COUNT) hotbar.push(null);
  return hotbar;
}

export function validateInventory(value: unknown): readonly (ItemStack | null)[] {
  const length = Array.isArray(value) && value.length > 0 ? value.length : INVENTORY_SLOT_COUNT;
  return Inventory.deserialize(value, Math.min(length, INVENTORY_SLOT_COUNT)).serialize();
}

export function validateArmor(value: unknown): readonly (ItemStack | null)[] | undefined {
  if (value === undefined) return undefined;
  return Inventory.deserialize(value, ARMOR_SLOT_COUNT)
    .serialize()
    .map((stack) => (stack && itemDef(stack.itemId)?.armorSlot ? stack : null));
}

export function validateBedSpawn(
  value: unknown,
): { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | undefined {
  if (!isRecord(value)) return undefined;
  const x = finiteNumber(value['x']);
  const y = finiteNumber(value['y']);
  const z = finiteNumber(value['z']);
  if (x === null || y === null || z === null) return undefined;
  return { x, y, z, yaw: finiteNumber(value['yaw']) ?? 0 };
}

/** Bounded diff edits; invalid entries drop, duplicate indexes reject (ambiguous). */
export function validateEdits(value: unknown): [number, number][] | null {
  if (!Array.isArray(value) || value.length > MAX_BOUNDED_EDITS) return null;
  const seen = new Set<number>();
  const edits: [number, number][] = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [index, id] = entry as [unknown, unknown];
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) continue;
    if (typeof id !== 'number' || !isKnownBlockId(id)) continue;
    if (seen.has(index)) return null;
    seen.add(index);
    edits.push([index, id]);
  }
  return edits;
}
