import { BLOCK, blockDef } from '../config/blocks';
import type { GameModePolicy } from '../config/game-mode';
import { itemDef } from '../config/items';
import type { BlockEntities } from '../domain/block-entities';
import type { ChunkedWorld } from '../domain/chunked-world';
import type { WorldClock } from '../domain/clock';
import type { GameEvent } from '../domain/contracts';
import type { MobSystem } from '../domain/entities';
import { plant, till } from '../domain/farming';
import type { FluidSim } from '../domain/fluids';
import { canSleep, ensureChest, ensureFurnace, ensureSign, toggleOpenable } from '../domain/interact';
import type { Player } from '../domain/player';
import type { RaycastHit } from '../domain/raycast';
import type { Vitals } from '../domain/vitals';
import type { World } from '../domain/world';
import { BED_HEAL_AMOUNT, HOSTILE_SLEEP_RADIUS_BLOCKS } from './game-tuning';
import type { PanelRecord } from './panel-rules';
import { damageSelectedTool, selectedItemId, type BagRecord } from './player-actions';

export interface InteractDeps {
  readonly logic: World | ChunkedWorld;
  readonly player: Player;
  readonly bag: BagRecord;
  readonly policy: GameModePolicy;
  readonly entities: BlockEntities;
  readonly fluids: FluidSim | null;
  readonly panels: PanelRecord;
  readonly mobs: MobSystem | null;
  readonly clock: WorldClock;
  readonly vitals: Vitals;
  readonly aim: (selectable?: (blockId: number) => boolean) => RaycastHit | null;
  readonly grant: (itemId: string, count: number) => void;
  readonly emit: (event: GameEvent) => void;
  readonly emitHud: () => void;
  readonly markDirty: () => void;
  readonly logPlace: (outcome: 'success' | 'blocked', detail: string) => void;
  readonly setBedSpawn: (spawn: { x: number; y: number; z: number; yaw: number }) => void;
}

function consumeSelected(deps: InteractDeps, itemId: string): void {
  if (deps.policy.consumesInventory) deps.bag.inventory.remove(itemId, 1);
}

/** Use-action on the aimed block / with the selected item. True = handled. */
export function interact(deps: InteractDeps): boolean {
  const { logic, player, entities, fluids, panels } = deps;
  const itemId = selectedItemId(deps.bag);
  if (itemId === 'bucket') {
    const hit = deps.aim((id) => id === BLOCK.water || id === BLOCK.lava);
    if (hit && fluids) {
      const filled = fluids.fillBucket({ x: hit.x, y: hit.y, z: hit.z });
      if (filled) {
        consumeSelected(deps, 'bucket');
        deps.grant(filled, 1);
        deps.emitHud();
        return true;
      }
    }
    return false;
  }
  const hit = deps.aim();
  if (!hit) return false;
  const def = blockDef(hit.blockId);
  if (itemId && itemDef(itemId)?.tool === 'hoe' && till(logic, hit.x, hit.y, hit.z, itemId)) {
    if (damageSelectedTool(deps.bag)) deps.emit({ type: 'ui-click' });
    deps.emitHud();
    return true;
  }
  if (itemId && plant(logic, entities, hit.x, hit.y, hit.z, itemId)) {
    consumeSelected(deps, itemId);
    deps.emitHud();
    return true;
  }
  if ((itemId === 'water-bucket' || itemId === 'lava-bucket') && fluids) {
    const dest = { x: hit.x + hit.nx, y: hit.y + hit.ny, z: hit.z + hit.nz };
    if (fluids.emptyBucket(dest, itemId === 'water-bucket' ? 'water' : 'lava')) {
      consumeSelected(deps, itemId);
      deps.grant('bucket', 1);
      deps.emitHud();
      return true;
    }
    return false;
  }
  if (!def?.interact) return false;
  const pos = { x: hit.x, y: hit.y, z: hit.z };
  switch (def.interact) {
    case 'chest':
      ensureChest(entities, pos.x, pos.y, pos.z);
      panels.panel = { kind: 'chest', pos };
      break;
    case 'furnace':
      ensureFurnace(entities, pos.x, pos.y, pos.z);
      panels.panel = { kind: 'furnace', pos };
      break;
    case 'crafting-table':
      panels.panel = { kind: 'crafting-table', pos };
      break;
    case 'sign':
      ensureSign(entities, pos.x, pos.y, pos.z);
      panels.panel = { kind: 'sign', pos };
      break;
    case 'door': {
      const open = toggleOpenable(entities, pos.x, pos.y, pos.z, hit.blockId);
      deps.logPlace(open === null ? 'blocked' : 'success', `door ${open ? 'open' : 'closed'}`);
      deps.markDirty();
      break;
    }
    case 'bed': {
      const hostiles = deps.mobs
        ? deps.mobs
            .all()
            .filter(
              (m) =>
                m.def.temperament === 'hostile' &&
                Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) < HOSTILE_SLEEP_RADIUS_BLOCKS,
            ).length
        : 0;
      const decision = canSleep({ phase: deps.clock.phase, nearbyHostiles: hostiles });
      deps.setBedSpawn({ x: pos.x + 0.5, y: pos.y + 1, z: pos.z + 0.5, yaw: player.yaw });
      if (decision.ok) {
        deps.clock.setTime(decision.wakeTime);
        deps.vitals.heal(BED_HEAL_AMOUNT);
        deps.emit({ type: 'day-phase', phase: 'dawn' });
        deps.logPlace('success', 'slept to dawn, spawn set');
      } else {
        deps.logPlace('blocked', `bed: ${decision.message}; spawn set`);
        deps.emit({ type: 'objective', id: 'bed', text: `${decision.message} Spawn point set.` });
      }
      deps.markDirty();
      break;
    }
  }
  deps.emit({ type: 'ui-click' });
  deps.emitHud();
  return true;
}
