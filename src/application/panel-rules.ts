import { CRAFTING_GRID_CELLS } from '../config/config';
import type { BlockEntities } from '../domain/block-entities';
import { matchGrid } from '../domain/grid-crafting';
import { ensureChest, ensureFurnace, getSignText, isFurnaceLit, SMELT_SECONDS } from '../domain/interact';
import type { ItemStack } from '../domain/inventory';
import type { Batch1PanelKind, OpenPanelState } from './ports';

/** Open panel + crafting-grid contents; plain record, no lifecycle. */
export interface PanelRecord {
  panel: { kind: Batch1PanelKind; pos: { x: number; y: number; z: number } | null } | null;
  readonly grid: (ItemStack | null)[];
}

export function createPanelRecord(): PanelRecord {
  return { panel: null, grid: Array.from({ length: CRAFTING_GRID_CELLS }, () => null) };
}

export type Grant = (itemId: string, count: number) => void;

export function panelHudState(record: PanelRecord, entities: BlockEntities): OpenPanelState | null {
  const panel = record.panel;
  if (!panel) return null;
  if (panel.kind === 'chest' && panel.pos) {
    const chest = ensureChest(entities, panel.pos.x, panel.pos.y, panel.pos.z);
    return { kind: 'chest', pos: panel.pos, chestSlots: chest.slots.map((st) => (st ? Object.assign({}, st) : null)) };
  }
  if (panel.kind === 'furnace' && panel.pos) {
    const f = ensureFurnace(entities, panel.pos.x, panel.pos.y, panel.pos.z);
    return {
      kind: 'furnace',
      pos: panel.pos,
      furnace: {
        input: f.input ? { ...f.input } : null,
        fuel: f.fuel ? { ...f.fuel } : null,
        output: f.output ? { ...f.output } : null,
        progressSeconds: f.progress,
        smeltTotalSeconds: SMELT_SECONDS,
        burnLeftSeconds: f.burnLeft,
        burnTotalSeconds: f.burnTotal,
        lit: isFurnaceLit(f),
      },
    };
  }
  if (panel.kind === 'sign' && panel.pos) {
    return { kind: 'sign', pos: panel.pos, signText: getSignText(entities, panel.pos.x, panel.pos.y, panel.pos.z) };
  }
  if (panel.kind === 'crafting-table') {
    const match = matchGrid(record.grid.map((c) => c?.itemId ?? null));
    return {
      kind: 'crafting-table',
      pos: panel.pos,
      craftingGrid: record.grid.map((c) => (c ? Object.assign({}, c) : null)),
      craftingResult: match ? { itemId: match.output, count: match.count } : null,
    };
  }
  return { kind: 'armor', pos: null };
}

/** Close the panel, returning crafting-grid items to the bag. */
export function closePanel(record: PanelRecord, grant: Grant): void {
  for (let i = 0; i < record.grid.length; i++) {
    const stack = record.grid[i];
    if (stack) grant(stack.itemId, stack.count);
    record.grid[i] = null;
  }
  record.panel = null;
}
