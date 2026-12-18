import type { ToolKind } from '../config/blocks';

/**
 * Whether breaking a block yields its drop (2026-12-18).
 *
 * The block table's `tool` is the *preferred* tool (break speed), not a
 * requirement — except pickaxe blocks (stone/ores), which need a pickaxe
 * to drop anything, as in vanilla Minecraft. The previous rule required
 * the matching tool for every block, so a new survival player hand-breaking
 * grass/dirt/sand/logs collected nothing, the hotbar stayed at 0, and
 * placing looked broken even after collecting "blocks".
 */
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
