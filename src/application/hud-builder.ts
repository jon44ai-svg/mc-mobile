import { BLOCKS, blockDef } from '../config/blocks';
import { bowDrawPower, totalArmorPoints, type ArmorSet } from '../domain/combat';
import type { Inventory } from '../domain/inventory';
import type { ObjectiveTracker } from '../domain/objectives';
import type { RaycastHit } from '../domain/raycast';
import { CREATIVE_HOTBAR_COUNT } from './game-tuning';
import type { HudState, OpenPanelState } from './ports';
import type { GameModePolicy } from './state/game-mode';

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
}

/** Assemble the throttled HUD snapshot the shell renders. Pure. */
export function buildHud(input: HudSnapshotInput): HudState {
  const { inventory, target } = input;
  return {
    mode: input.policy.mode,
    selectedSlot: input.selectedSlot,
    hotbar: input.hotbar.map((itemId) => {
      if (!itemId) return null;
      // Survival count can be 0: the shortcut stays and the UI shows
      // "0" dimmed instead of pretending the stack is still there.
      const count = input.policy.hasInfiniteHotbarCounts ? CREATIVE_HOTBAR_COUNT : inventory.count(itemId);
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
  };
}
