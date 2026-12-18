import { DEFAULT_STACK_SIZE } from '../../config/config';
import { itemDef } from '../../config/items';
import type { ItemStack } from '../inventory';
import { CHEST_SLOTS, MAX_CROP_STAGE, MAX_SIGN_CHARS, type BlockEntityState } from './types';

function cleanStack(raw: unknown): ItemStack | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r: Record<string, unknown> = Object.fromEntries(Object.entries(raw));
  if (typeof r['itemId'] !== 'string' || !itemDef(r['itemId'])) return null;
  const count = typeof r['count'] === 'number' ? Math.floor(r['count']) : 0;
  if (!Number.isFinite(count) || count <= 0) return null;
  const def = itemDef(r['itemId']);
  const stack: ItemStack = { itemId: r['itemId'], count: Math.min(count, def?.stack ?? DEFAULT_STACK_SIZE) };
  if (typeof r['durability'] === 'number' && Number.isFinite(r['durability']) && r['durability'] > 0) {
    const maxDurability = def?.durability;
    stack.durability =
      maxDurability !== undefined && Number.isFinite(maxDurability)
        ? Math.min(r['durability'], maxDurability)
        : r['durability'];
  }
  return stack;
}

const clampSeconds = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(3600, v)) : 0;

export function cleanBlockEntityState(raw: unknown): BlockEntityState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r: Record<string, unknown> = Object.fromEntries(Object.entries(raw));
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
      const stage = typeof r['stage'] === 'number' && Number.isFinite(r['stage']) ? Math.floor(r['stage']) : 0;
      return { kind: 'crop', stage: Math.max(0, Math.min(MAX_CROP_STAGE, stage)) };
    }
    case 'fluid': {
      const level = typeof r['level'] === 'number' && Number.isFinite(r['level']) ? Math.floor(r['level']) : 0;
      return { kind: 'fluid', level: Math.max(0, Math.min(7, level)), source: r['source'] === true };
    }
    default:
      return null;
  }
}

export function cloneBlockEntityState(state: BlockEntityState): BlockEntityState {
  switch (state.kind) {
    case 'chest':
      return { kind: 'chest', slots: state.slots.map((slot) => (slot ? { ...slot } : null)) };
    case 'furnace':
      return {
        ...state,
        input: state.input ? { ...state.input } : null,
        fuel: state.fuel ? { ...state.fuel } : null,
        output: state.output ? { ...state.output } : null,
      };
    case 'openable':
    case 'sign':
    case 'crop':
    case 'fluid':
      return { ...state };
  }
}
