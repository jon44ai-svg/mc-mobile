import type { ToolKind } from './blocks';
import { DEFAULT_STACK_SIZE } from './config';

/** Item definition shape; registry data lives in items-*.ts. */

/** Creative-palette grouping; derived from the def, never hand-listed per item. */
export type ItemCategory = 'blocks' | 'tools' | 'food' | 'materials';

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly ui: string;
  readonly category: ItemCategory;
  /** Block id placed when used, if this item is a block. */
  readonly blockId: number | null;
  readonly tool: ToolKind;
  /** Tool tier: 0 hand, 1 wood, 2 stone, 3 iron, 4 diamond. */
  readonly tier: number;
  /** Break-speed multiplier when used on its preferred material. */
  readonly speed: number;
  /** Uses before breaking; Infinity for blocks/food/materials. */
  readonly durability: number;
  /** Hunger restored when eaten, 0 = not food. */
  readonly food: number;
  readonly stack: number;
  readonly armorSlot: 'helmet' | 'chestplate' | 'leggings' | 'boots' | null;
  readonly armorPoints: number;
  readonly damage: number;
}

export function defineItem(partial: Partial<ItemDef> & Pick<ItemDef, 'id' | 'name' | 'ui'>): ItemDef {
  const def: Omit<ItemDef, 'category'> & Pick<ItemDef, 'id' | 'name' | 'ui'> = {
    blockId: null,
    tool: 'none',
    tier: 0,
    speed: 1,
    durability: Infinity,
    food: 0,
    stack: DEFAULT_STACK_SIZE,
    armorSlot: null,
    armorPoints: 0,
    damage: 1,
    ...partial,
  };
  const category: ItemCategory =
    partial.category ??
    (def.blockId !== null
      ? 'blocks'
      : def.tool !== 'none' || def.armorSlot !== null || def.id === 'shield'
        ? 'tools'
        : def.food > 0
          ? 'food'
          : 'materials');
  return Object.freeze({ ...def, category });
}
