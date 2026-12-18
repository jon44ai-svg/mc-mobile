import { BLOCK } from '../config/blocks';
import type { Player } from '../domain/player';
import { blockAt, isSolid, surfaceY } from './aiming';
import { hurt } from './damage';
import { emitEvent } from './events';
import type { GameState } from './game-state';
import { PICKUP_RADIUS_BLOCKS } from './game-tuning';

export function updateMobs(state: GameState, player: Player, dtSeconds: number): void {
  if (state.mobs) {
    const events = state.mobs.update(dtSeconds, {
      isSolid: (x, y, z) => isSolid(state, x, y, z),
      surfaceY: (x, z) => surfaceY(state, x, z),
      surfaceBlockId: (x, z) => state.logic?.surfaceBlockId(x, z) ?? null,
      playerPos: player.pos,
      isNight: state.clock.isNight,
      rng: state.rng.mobs,
      damagePlayer: (amount, from, mob) => {
        if (state.policy.takesDamage) hurt(state, amount, mob.kind, from);
      },
      shootArrow: (arrow) => {
        state.arrows.push(arrow);
      },
      liquidAt: (x, y, z) => blockAt(state, { x, y, z }) === BLOCK.water,
    });
    for (const event of events) {
      // MobSystem also returns a hurt event mirroring damagePlayer;
      // damage is applied in the callback, so don't double-emit hurt.
      if (event.type === 'hurt') continue;
      emitEvent(state, event);
    }
  }
}

export function collectPickups(state: GameState, player: Player): void {
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const pickup = state.pickups[i];
    if (!pickup) continue;
    const d = Math.hypot(pickup.pos.x - player.pos.x, pickup.pos.y - player.pos.y, pickup.pos.z - player.pos.z);
    if (d < PICKUP_RADIUS_BLOCKS) {
      const left = state.bag.inventory.add(pickup.stack.itemId, pickup.stack.count);
      if (left < pickup.stack.count)
        emitEvent(state, { type: 'item-gained', itemId: pickup.stack.itemId, count: pickup.stack.count - left });
      if (left <= 0) state.pickups.splice(i, 1);
      else pickup.stack = { itemId: pickup.stack.itemId, count: left };
      state.save.markDirty();
    }
  }
}
