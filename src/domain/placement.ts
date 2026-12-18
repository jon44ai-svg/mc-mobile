import { AIR, BLOCK, isSolidBlock } from '../config/blocks';
import type { GameMode, PlaceBlockedReason } from './contracts';
import type { RaycastHit } from './raycast';

export type { PlaceBlockedReason };

/**
 * Pure block-placement rules (extracted from Game.#placeOnce, 2026-12-18).
 *
 * Every rejection carries a reason so the shell can tell the player *why*
 * nothing happened. Before this, all failures were silent returns — in
 * survival the default hotbar shows block icons with an invisible count of
 * 0, so placing looked simply broken (Jo's report). The game applies the
 * plan (world.set + inventory decrement); this module only decides.
 */

export interface PlacementItem {
  readonly blockId: number | null;
  readonly food: number;
}

export interface PlacementInput {
  readonly itemId: string | null;
  readonly item: PlacementItem | undefined;
  readonly mode: GameMode;
  /** Copies of the selected item owned (survival gate; ignored in creative). */
  readonly ownedCount: number;
  readonly hit: RaycastHit | null;
  /** Block id currently in the destination cell (AIR when no hit). */
  readonly existing: number;
  readonly destinationInBounds: boolean;
  /** Destination cell intersects the player AABB. */
  readonly overlapsPlayer: boolean;
}

export type PlacementPlan =
  | {
      readonly ok: true;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly blockId: number;
      /** Survival consumes one item; creative is unlimited. */
      readonly consume: boolean;
    }
  | { readonly ok: false; readonly reason: PlaceBlockedReason | 'food' };

export function planPlacement(input: PlacementInput): PlacementPlan {
  const { itemId, item, hit } = input;
  if (!itemId || !item) return { ok: false, reason: 'no-item' };
  if (item.food > 0) return { ok: false, reason: 'food' };
  if (item.blockId === null) return { ok: false, reason: 'not-placeable' };
  if (input.mode === 'survival' && input.ownedCount <= 0) return { ok: false, reason: 'out-of-stock' };
  if (!hit || (hit.nx === 0 && hit.ny === 0 && hit.nz === 0)) return { ok: false, reason: 'no-target' };
  const x = hit.x + hit.nx;
  const y = hit.y + hit.ny;
  const z = hit.z + hit.nz;
  if (!input.destinationInBounds) return { ok: false, reason: 'out-of-bounds' };
  if (input.existing !== AIR && input.existing !== BLOCK.water && input.existing !== BLOCK.flower) {
    return { ok: false, reason: 'blocked' };
  }
  if (isSolidBlock(item.blockId) && input.overlapsPlayer) return { ok: false, reason: 'too-close' };
  return { ok: true, x, y, z, blockId: item.blockId, consume: input.mode === 'survival' };
}
