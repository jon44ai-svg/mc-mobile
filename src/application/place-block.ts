import { AIR } from '../config/blocks';
import { isInsideWorldExtent } from '../config/config';
import { itemDef } from '../config/items';
import type { PlaceBlockedReason } from '../domain/contracts';
import type { ActionOutcome } from '../domain/logging';
import { planPlacement } from '../domain/placement';
import { aim, settleColumn } from './aiming';
import { eatSelectedAction } from './bag-actions';
import { emitEvent, emitHud, grant, logAction } from './events';
import type { GameState } from './game-state';
import { interact, type InteractDeps } from './interact';
import { selectedItemId } from './player-actions';

/** Diagnostic-log outcome for each place-blocked reason. */
const PLACE_BLOCKED_OUTCOME: Readonly<Record<PlaceBlockedReason, ActionOutcome>> = {
  'no-item': 'empty-hand',
  'not-placeable': 'not-placeable',
  'out-of-stock': 'no-inventory',
  'no-target': 'no-target',
  'out-of-bounds': 'out-of-bounds',
  blocked: 'occupied',
  'too-close': 'player-overlap',
};

function interactDeps(
  state: GameState,
  logic: NonNullable<GameState['logic']>,
  player: NonNullable<GameState['player']>,
): InteractDeps {
  return {
    logic,
    player,
    bag: state.bag,
    policy: state.policy,
    entities: state.entities,
    fluids: state.fluids,
    panels: state.panels,
    mobs: state.mobs,
    clock: state.clock,
    vitals: state.vitals,
    aim: (selectable) => aim(state, selectable),
    grant: (itemId, count) => grant(state, itemId, count),
    emit: (event) => emitEvent(state, event),
    emitHud: () => emitHud(state),
    markDirty: () => state.save.markDirty(),
    logPlace: (outcome, detail) => logAction(state, 'place', outcome, detail),
    setBedSpawn: (spawn) => {
      state.bedSpawn = spawn;
    },
  };
}

export function placeOnce(state: GameState, source = 'repeat'): void {
  if (state.session.isPaused) {
    logAction(state, 'place', 'paused', source);
    return;
  }
  if (state.session.isDead) {
    logAction(state, 'place', 'dead', source);
    return;
  }
  const world = state.logic;
  const player = state.player;
  if (!world || !player) {
    logAction(state, 'place', 'blocked', `${source} not-started`);
    return;
  }
  state.audio.unlock();
  if (source !== 'held-repeat' && interact(interactDeps(state, world, player))) return;
  const itemId = selectedItemId(state.bag);
  const item = itemId ? itemDef(itemId) : undefined;
  const hit = aim(state);
  const dest = hit ? { x: hit.x + hit.nx, y: hit.y + hit.ny, z: hit.z + hit.nz } : null;
  const plan = planPlacement({
    itemId,
    item,
    policy: state.policy,
    ownedCount: itemId ? state.bag.inventory.count(itemId) : 0,
    hit,
    existing: dest ? world.get(dest.x, dest.y, dest.z) : AIR,
    destinationInBounds: dest
      ? world.inBounds(dest.x, dest.y, dest.z) && isInsideWorldExtent(dest.x, dest.y, dest.z)
      : false,
    overlapsPlayer: dest ? player.overlapsBlock(dest.x, dest.y, dest.z) : false,
  });
  if (!plan.ok) {
    if (plan.reason === 'food') {
      eatSelectedAction(state);
      return;
    }
    // Never fail silently: the shell toasts the reason (e.g. survival
    // hotbar block with 0 owned looked identical to having blocks), and
    // the diagnostic log records the same reason as an action outcome.
    logAction(state, 'place', PLACE_BLOCKED_OUTCOME[plan.reason], `${source} ${itemId ?? 'none'} ${plan.reason}`);
    emitEvent(state, { type: 'place-blocked', reason: plan.reason, itemId });
    return;
  }
  if (!world.set(plan.x, plan.y, plan.z, plan.blockId)) {
    logAction(state, 'place', 'blocked', `${source} ${itemId} set-refused`);
    emitEvent(state, { type: 'place-blocked', reason: 'blocked', itemId });
    return;
  }
  logAction(state, 'place', 'success', `${source} ${itemId}`);
  settleColumn(state, plan.x, plan.y, plan.z);
  state.rendering?.viewModel.swing();
  emitEvent(state, { type: 'block-placed', x: plan.x, y: plan.y, z: plan.z, blockId: plan.blockId });
  if (plan.consume && itemId) state.bag.inventory.remove(itemId, 1);
  state.fluids?.notifyChanged(plan.x, plan.y, plan.z);
  emitHud(state);
}
