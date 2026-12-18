import type { Vec3 } from '../contracts';
import type { ItemStack } from '../inventory';
import { ARMOR_SLOTS, cloneArmorSet, emptyArmorSet, type ArmorSet } from './armor';
import { cloneStack, isLiveStack } from './stack';

export type DeathDropMode = 'keep' | 'drop';

export interface DeathDropPlan {
  /** Stacks to spawn as pickups at the death site (empty in keep mode). */
  readonly dropped: readonly ItemStack[];
  /** Inventory slots after death (same length as input). */
  readonly keptSlots: readonly (ItemStack | null)[];
  readonly keptArmor: ArmorSet;
  /** Extra carried stacks after death (e.g. offhand shield), same length. */
  readonly keptExtra: readonly (ItemStack | null)[];
}

/**
 * Plan what happens to everything the player carries on death.
 * 'keep': nothing drops (keep-inventory). 'drop': every live stack drops —
 * inventory first, then armor in slot order, then extras (offhand) — and the
 * player respawns empty-handed. Dead/invalid stacks are discarded either
 * way, matching Inventory.cleanup. Inputs are not mutated.
 */
export function planDeathDrops(
  slots: readonly (ItemStack | null)[],
  armor: ArmorSet,
  mode: DeathDropMode,
  extra: readonly (ItemStack | null)[] = [],
): DeathDropPlan {
  const liveSlots = slots.map((s) => (isLiveStack(s) ? cloneStack(s) : null));
  const liveArmor = cloneArmorSet(armor);
  for (const slot of ARMOR_SLOTS) {
    if (!isLiveStack(liveArmor[slot])) liveArmor[slot] = null;
  }
  const liveExtra = extra.map((s) => (isLiveStack(s) ? cloneStack(s) : null));

  if (mode === 'keep') {
    return { dropped: [], keptSlots: liveSlots, keptArmor: liveArmor, keptExtra: liveExtra };
  }
  const dropped: ItemStack[] = [];
  for (const s of liveSlots) if (s) dropped.push(s);
  for (const slot of ARMOR_SLOTS) {
    const s = liveArmor[slot];
    if (s) dropped.push(s);
  }
  for (const s of liveExtra) if (s) dropped.push(s);
  return {
    dropped,
    keptSlots: liveSlots.map(() => null),
    keptArmor: emptyArmorSet(),
    keptExtra: liveExtra.map(() => null),
  };
}

export const RESPAWN_HEALTH = 20;
export const RESPAWN_HUNGER = 20;

export interface RespawnPlan {
  readonly pos: Vec3;
  readonly source: 'bed' | 'world';
  readonly health: number;
  readonly hunger: number;
}

/**
 * Decide where/how the player respawns: at their bed spawn when one is set
 * and still valid (bed present and unobstructed — the caller checks the
 * world and passes `bedValid`), otherwise at world spawn. Vitals reset full.
 */
export function planRespawn(input: {
  readonly bedSpawn: Vec3 | null;
  readonly bedValid: boolean;
  readonly worldSpawn: Vec3;
}): RespawnPlan {
  const bed = input.bedSpawn;
  const bedUsable =
    bed !== null && input.bedValid && Number.isFinite(bed.x) && Number.isFinite(bed.y) && Number.isFinite(bed.z);
  return {
    pos: bedUsable ? { ...bed } : { ...input.worldSpawn },
    source: bedUsable ? 'bed' : 'world',
    health: RESPAWN_HEALTH,
    hunger: RESPAWN_HUNGER,
  };
}
