import { AIR, BLOCK, isSolidBlock } from '../config/blocks';
import type { GameModePolicy } from '../config/game-mode';
import type { PlaceBlockedReason } from './contracts';
import type { RaycastHit } from './raycast';

export type { PlaceBlockedReason };

/**
 * Placement reads one capability of the canonical config policy,
 * injected by the caller instead of scattered mode checks.
 */
export type PlacementPolicy = Pick<GameModePolicy, 'consumesInventory'>;

export interface PlacementItem {
  readonly blockId: number | null;
  readonly food: number;
}

export interface PlacementInput {
  readonly itemId: string | null;
  readonly item: PlacementItem | undefined;
  readonly policy: PlacementPolicy;
  readonly ownedCount: number;
  readonly hit: RaycastHit | null;
  readonly existing: number;
  readonly destinationInBounds: boolean;
  readonly overlapsPlayer: boolean;
}

export type PlacementPlan =
  | {
      readonly ok: true;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly blockId: number;
      readonly consume: boolean;
    }
  | { readonly ok: false; readonly reason: PlaceBlockedReason | 'food' };

const REPLACEABLE: ReadonlySet<number> = new Set([AIR, BLOCK.water, BLOCK.flower]);

export function planPlacement(input: PlacementInput): PlacementPlan {
  const { policy } = input;
  const { itemId, item, hit } = input;
  if (!itemId || !item) return { ok: false, reason: 'no-item' };
  if (item.food > 0) return { ok: false, reason: 'food' };
  if (item.blockId === null) return { ok: false, reason: 'not-placeable' };
  if (policy.consumesInventory && input.ownedCount <= 0) return { ok: false, reason: 'out-of-stock' };
  if (!hit || (hit.nx === 0 && hit.ny === 0 && hit.nz === 0)) return { ok: false, reason: 'no-target' };
  if (!input.destinationInBounds) return { ok: false, reason: 'out-of-bounds' };
  if (!REPLACEABLE.has(input.existing)) return { ok: false, reason: 'blocked' };
  if (isSolidBlock(item.blockId) && input.overlapsPlayer) return { ok: false, reason: 'too-close' };
  return {
    ok: true,
    x: hit.x + hit.nx,
    y: hit.y + hit.ny,
    z: hit.z + hit.nz,
    blockId: item.blockId,
    consume: policy.consumesInventory,
  };
}
