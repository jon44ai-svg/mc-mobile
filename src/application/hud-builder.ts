import { BLOCKS, blockDef } from '../config/blocks';
import { DEFAULT_STACK_SIZE } from '../config/config';
import type { GameModePolicy } from '../config/game-mode';
import { MOB_HEALTH_BAR_MAX } from '../config/health';
import { bowDrawPower, mobDisplayName, mobHealthBarVisible, totalArmorPoints, type ArmorSet } from '../domain/combat';
import type { Inventory } from '../domain/inventory';
import type { ObjectiveTracker } from '../domain/objectives';
import type { RaycastHit } from '../domain/raycast';
import { damageBearingRad, MAX_HEALTH, MAX_HUNGER } from '../domain/vitals';
import type { HudLastDamage, HudMobHealth, HudState, OpenPanelState } from './ports';

/** Raw mob snapshot the coordinator feeds in (projection done by caller). */
export type HudMobInput = Omit<HudMobHealth, 'name'> & { readonly kind: string };

/** Raw landed-hit snapshot; builder derives the relative bearing. */
export interface HudDamageInput {
  readonly amount: number;
  readonly cause: string;
  readonly sourcePos: { x: number; y: number; z: number } | null;
  readonly atMs: number;
}

function buildLastDamage(input: HudSnapshotInput): HudLastDamage | null {
  const damage = input.lastDamage;
  if (!damage || !input.policy.takesDamage || damage.amount <= 0) return null;
  const directionRad =
    damage.sourcePos && input.playerPos ? damageBearingRad(input.playerPos, damage.sourcePos, input.yaw) : null;
  return { amount: damage.amount, cause: damage.cause, directionRad, atMs: damage.atMs };
}

function buildMobHealth(input: HudSnapshotInput): readonly HudMobHealth[] {
  return (
    (input.mobs ?? [])
      .filter((mob) =>
        mobHealthBarVisible({
          health: mob.health,
          aimed: mob.aimed,
          lastDamagedAtMs: mob.lastDamagedAtMs,
          nowMs: input.now,
        }),
      )
      // oxlint-disable-next-line unicorn/no-array-sort -- filter() copy; caller input not mutated
      .sort((a, b) => a.distanceBlocks - b.distanceBlocks)
      .slice(0, MOB_HEALTH_BAR_MAX)
      .map((mob) => ({
        id: mob.id,
        name: mobDisplayName(mob.kind),
        health: mob.health,
        maxHealth: mob.maxHealth,
        hostile: mob.hostile,
        aimed: mob.aimed,
        screenX: mob.screenX,
        screenY: mob.screenY,
        distanceBlocks: mob.distanceBlocks,
        lastDamagedAtMs: mob.lastDamagedAtMs,
        lastDamageAmount: mob.lastDamageAmount,
      }))
  );
}

export interface HudSnapshotInput {
  readonly policy: GameModePolicy;
  readonly selectedSlot: number;
  readonly hotbar: readonly (string | null)[];
  readonly inventory: Inventory;
  readonly health: number;
  readonly hunger: number;
  readonly fps: number;
  readonly backend: string;
  readonly playerPos: { x: number; y: number; z: number } | null;
  readonly yaw: number;
  readonly timeOfDay: number;
  readonly target: RaycastHit | null;
  readonly crackProgress: number;
  readonly isFlying: boolean;
  readonly isPaused: boolean;
  readonly isDead: boolean;
  readonly hasSaveFailed: boolean;
  readonly objectives: ObjectiveTracker;
  readonly panel: OpenPanelState | null;
  readonly armor: ArmorSet;
  readonly bowDrawStart: number | null;
  readonly keepInventory: boolean;
  readonly now: number;
  /** Optional until damage/mob wiring lands in events/damage/render-frame. */
  readonly lastDamage?: HudDamageInput | null;
  readonly deathCause?: string | null;
  readonly mobs?: readonly HudMobInput[];
}

/** Assemble the throttled HUD snapshot the shell renders. Pure. */
export function buildHud(input: HudSnapshotInput): HudState {
  const { inventory, target } = input;
  return {
    mode: input.policy.mode,
    selectedSlot: input.selectedSlot,
    hotbar: input.hotbar.map((itemId) => {
      if (!itemId) return null;
      const count = input.policy.unlimitedStacks ? DEFAULT_STACK_SIZE : inventory.count(itemId);
      // Stock ran out: the slot renders empty (Jo, 2026-12-19 screenshot:
      // a dimmed "Clay 0" slot reads as a bug). The assignment itself is
      // kept in game state, so collecting more restores the shortcut.
      if (count <= 0) return null;
      const tool = inventory.slots.find((s) => s?.itemId === itemId && s.durability !== undefined);
      return { itemId, count, ...(tool?.durability !== undefined ? { durability: tool.durability } : {}) };
    }),
    inventory: inventory.serialize(),
    health: input.health,
    hunger: input.hunger,
    fps: Math.round(input.fps),
    backend: input.backend,
    coords: input.playerPos
      ? { x: Math.floor(input.playerPos.x), y: Math.floor(input.playerPos.y), z: Math.floor(input.playerPos.z) }
      : { x: 0, y: 0, z: 0 },
    yaw: input.yaw,
    timeOfDay: input.timeOfDay,
    targetName: target ? (BLOCKS[target.blockId]?.name ?? null) : null,
    targetBreakable: target ? Number.isFinite(blockDef(target.blockId)?.hardness ?? 0) : false,
    crackProgress: input.crackProgress,
    flying: input.isFlying,
    paused: input.isPaused,
    dead: input.isDead,
    saveFailed: input.hasSaveFailed,
    objectives: input.objectives.all().map((o) => ({ id: o.id, text: o.description, done: o.complete })),
    panel: input.panel,
    armor: input.armor,
    armorPoints: totalArmorPoints(input.armor),
    bowDraw: input.bowDrawStart !== null ? bowDrawPower((input.now - input.bowDrawStart) / 1000) : null,
    keepInventory: input.keepInventory,
    maxHealth: MAX_HEALTH,
    maxHunger: MAX_HUNGER,
    lastDamage: buildLastDamage(input),
    deathCause: input.isDead ? (input.deathCause ?? null) : null,
    mobHealth: buildMobHealth(input),
  };
}
