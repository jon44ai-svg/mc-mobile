import { clampToWorldExtent, INVENTORY_CAPACITY, PLAYER_HALF_WIDTH_BLOCKS } from '../config/config';
import { Inventory } from '../domain/inventory';
import type { SaveSnapshot } from '../domain/save';
import { Vitals } from '../domain/vitals';
import type { World } from '../domain/world';
import type { GameState } from './game-state';
import { STARTER_APPLE_COUNT } from './game-tuning';
import { applySnapshot } from './world-window';

/** Apply a decoded snapshot to live state; false = unapplicable, no partial trust. */
export function restoreSnapshot(state: GameState, world: World, snapshot: SaveSnapshot): boolean {
  const player = state.player;
  if (!player) return false;
  const origin = applySnapshot(world, state.chunked, snapshot);
  if (!origin) return false;
  state.windowOrigin = origin;
  player.pos = {
    // Legacy streaming saves may sit beyond the 1024 extent; clamp in.
    x: state.chunked
      ? clampToWorldExtent(snapshot.player.pos.x, PLAYER_HALF_WIDTH_BLOCKS)
      : Math.min(world.sx - 0.5, Math.max(0.5, snapshot.player.pos.x)),
    y: Math.min(world.sy + 8, Math.max(1, snapshot.player.pos.y)),
    z: state.chunked
      ? clampToWorldExtent(snapshot.player.pos.z, PLAYER_HALF_WIDTH_BLOCKS)
      : Math.min(world.sz - 0.5, Math.max(0.5, snapshot.player.pos.z)),
  };
  player.yaw = snapshot.player.yaw;
  player.pitch = snapshot.player.pitch;
  state.bag.selectedSlot = snapshot.selectedSlot;
  state.bag.hotbar = [...snapshot.hotbar];
  state.bag.inventory = Inventory.deserialize(snapshot.inventory, INVENTORY_CAPACITY);
  state.vitals = new Vitals(snapshot.health, snapshot.hunger);
  state.clock.setTime(snapshot.timeOfDay);
  if (snapshot.objectives !== undefined) state.objectives.restore(snapshot.objectives);
  if (snapshot.entities !== undefined) state.entities.load(snapshot.entities);
  if (snapshot.armor) {
    const slots = ['helmet', 'chestplate', 'leggings', 'boots'] as const;
    slots.forEach((slot, i) => {
      const stack = snapshot.armor?.[i];
      if (stack) state.armor = { ...state.armor, [slot]: { ...stack } };
    });
  }
  if (snapshot.bedSpawn) state.bedSpawn = { ...snapshot.bedSpawn };
  state.fluids?.seedFromEntities();
  // Settings captured with the save (sanitized by the codec) restore
  // before renderer/audio are built from them; the shell adopts them
  // so its settings UI/store agree with the game.
  if (snapshot.settings) {
    state.settings = snapshot.settings;
    state.args.callbacks.onSettingsRestored?.(snapshot.settings);
  }
  return true;
}

export function grantStarterKit(state: GameState): void {
  state.bag.inventory.add('apple', STARTER_APPLE_COUNT);
  state.bag.inventory.add('wood-pickaxe', 1);
  state.bag.hotbar = ['wood-pickaxe', 'apple', null, null, null, null, null, null, null];
  state.bag.selectedSlot = 0;
}
