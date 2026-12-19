import { BLOCK } from '../config/blocks';
import { CONFIG } from '../config/config';
import { itemDef } from '../config/items';
import type { GameEvent } from '../domain/contracts';
import type { ActionOutcome, LogAction, LogEventInput } from '../domain/logging';
import type { RaycastHit } from '../domain/raycast';
import type { GameState } from './game-state';
import { RESPAWN_PITCH_RADIANS, SPAWN_EPSILON_BLOCKS } from './game-tuning';
import { buildHud } from './hud-builder';
import { mobHealthInputsForState } from './mob-health-input';
import { panelHudState } from './panel-rules';
import { selectedItemId } from './player-actions';
import { fillWindow, recentredOrigin } from './world-window';

export function logEvent(state: GameState, event: LogEventInput): void {
  state.args.log.record(event);
}

export function logAction(state: GameState, action: LogAction, outcome: ActionOutcome, detail?: string): void {
  logEvent(state, { kind: 'action', action, outcome, ...(detail === undefined ? {} : { detail }) });
}

export function emitEvent(state: GameState, event: GameEvent): void {
  state.audio.play(event);
  state.args.callbacks.onEvent(event);
  if (event.type === 'objective') return;
  for (const completion of state.objectives.consume(event)) {
    state.audio.play(completion);
    state.args.callbacks.onEvent(completion);
  }
}

export function emitHud(state: GameState, target: RaycastHit | null = null): void {
  const crack = state.actions.crack;
  const nowMs = performance.now();
  state.hud = buildHud({
    policy: state.policy,
    selectedSlot: state.bag.selectedSlot,
    hotbar: state.bag.hotbar,
    inventory: state.bag.inventory,
    health: state.vitals.health,
    hunger: state.vitals.hunger,
    fps: state.fps,
    backend: state.backend,
    playerPos: state.player ? state.player.pos : null,
    yaw: state.player?.yaw ?? 0,
    timeOfDay: state.clock.time,
    target,
    crackProgress: crack ? Math.min(1, crack.progress) : 0,
    isFlying: state.isFlying,
    isPaused: state.session.isPaused,
    isDead: state.session.isDead,
    hasSaveFailed: state.save.hasFailed,
    objectives: state.objectives,
    panel: panelHudState(state.panels, state.entities),
    armor: state.armor,
    bowDrawStart: state.actions.bowDrawStart,
    keepInventory: state.settings.keepInventory,
    now: nowMs,
    lastDamage: state.lastDamage,
    deathCause: state.deathCause,
    mobs: mobHealthInputsForState(state, nowMs),
  });
  if (state.session.hasStarted && !state.session.isDisposed) state.args.callbacks.onHud(state.hud);
}

/** Add to the bag; overflow becomes a walk-over pickup at the player. */
export function grant(state: GameState, itemId: string, count: number): void {
  const left = state.bag.inventory.add(itemId, count);
  if (left < count) emitEvent(state, { type: 'item-gained', itemId, count: count - left });
  if (left > 0 && state.player) {
    state.pickups.push({ pos: { ...state.player.pos }, stack: { itemId, count: left } });
  }
  state.save.markDirty();
}

export function syncViewModel(state: GameState): void {
  const itemId = selectedItemId(state.bag);
  const def = itemId ? itemDef(itemId) : undefined;
  state.rendering?.viewModel.setBlock(def?.blockId ?? null);
}

export function syncWindow(state: GameState): void {
  const { world, chunked, player } = state;
  if (!world || !player || !chunked) return;
  // Edits mirror via onChange; the dirty set only tracks chunk
  // load/unload. Drain it so it stays bounded, and if entries were
  // evicted (overflow) reconcile by refilling the window from the
  // chunked source of truth instead of trusting the mirror.
  const overflowed = chunked.consumeDirtyOverflow();
  chunked.drainDirtyChunks();
  const origin = recentredOrigin(world, state.windowOrigin, player.pos) ?? (overflowed ? state.windowOrigin : null);
  if (!origin) return;
  const dxChunks = (origin.x - state.windowOrigin.x) / CONFIG.world.chunk;
  const dzChunks = (origin.z - state.windowOrigin.z) / CONFIG.world.chunk;
  state.windowOrigin = origin;
  const renderer = state.rendering?.worldRenderer;
  const refill = (): void => {
    fillWindow(world, chunked, origin);
    renderer?.group.position.set(origin.x, 0, origin.z);
  };
  // Remap in-window meshes; only the entering strip remeshes. A
  // same-origin overflow refill falls back to full rebuild inside.
  if (renderer) renderer.shiftWindow(dxChunks, dzChunks, refill);
  else refill();
}

/** Move the player to bed/world spawn and reset vitals. */
export function teleportToSpawn(state: GameState, announce: boolean): void {
  const player = state.player;
  if (!player) return;
  const bed = state.bedSpawn;
  const bedValid =
    bed !== null && state.logic?.get(Math.floor(bed.x), Math.floor(bed.y) - 1, Math.floor(bed.z)) === BLOCK.bed;
  const target = bedValid && bed ? bed : state.spawn;
  player.pos = { x: target.x, y: target.y + SPAWN_EPSILON_BLOCKS, z: target.z };
  player.vel = { x: 0, y: 0, z: 0 };
  player.yaw = target.yaw;
  syncWindow(state);
  player.pitch = RESPAWN_PITCH_RADIANS;
  state.vitals.reset();
  state.save.markDirty();
  if (announce) emitEvent(state, { type: 'respawned' });
  emitHud(state);
}
