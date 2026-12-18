import type { ToolKind } from '../config/blocks';

/** Pickaxe blocks need a pickaxe to drop; other blocks drop by hand. */
export interface HarvestBlock {
  readonly tool: ToolKind;
  readonly drop: string | null;
}

export interface HarvestTool {
  readonly tool: ToolKind;
  readonly tier: number;
}

export function canCollectDrop(block: HarvestBlock, tool: HarvestTool | undefined): boolean {
  if (block.drop === null) return false;
  if (block.tool !== 'pickaxe') return true;
  return tool?.tool === 'pickaxe' && tool.tier >= 1;
}
