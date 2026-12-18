import { BLOCK } from '../config/blocks';
import { CONFIG } from '../config/config';
import { tickAllCrops } from '../domain/farming';
import { isClimbing, tickFurnace } from '../domain/interact';
import type { Player } from '../domain/player';
import { Vitals } from '../domain/vitals';
import { blockAt, isSolid, surfaceY } from './aiming';
import { updateBreaking } from './break-block';
import { die, hurt, updateArrows } from './damage';
import { emitEvent, syncWindow } from './events';
import type { GameState } from './game-state';
import { placeOnce } from './place-block';
import { saveNow } from './save-game';

export function simulate(state: GameState, player: Player, dt: number): void {
  if (state.session.playing && !state.panels.panel) {
    const look = state.input.consumeLook();
    player.yaw -= look.dx;
    player.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, player.pitch - look.dy));

    const feetBlock = blockAt(state, player.pos);
    const eyeBlock = blockAt(state, player.eyePosition);
    const inLiquid =
      feetBlock === BLOCK.water || eyeBlock === BLOCK.water || feetBlock === BLOCK.lava || eyeBlock === BLOCK.lava;
    const climbing = isClimbing(feetBlock, blockAt(state, { x: player.pos.x, y: player.pos.y + 1, z: player.pos.z }));
    const wasGrounded = player.onGround;
    const jumpHeld = state.input.jumpHeld;
    player.update(dt, state.input.move, jumpHeld, {
      sprint: state.input.sprintHeld,
      fly: state.flying,
      downHeld: state.input.downHeld,
      inLiquid: inLiquid && !climbing,
      headInLiquid: eyeBlock === BLOCK.water,
      climbing,
    });
    if (jumpHeld && !wasGrounded && player.vel.y > 4) emitEvent(state, { type: 'jumped' });
    if (player.lastLandingImpact > 2) {
      emitEvent(state, { type: 'landed', impact: player.lastLandingImpact });
      if (state.policy.takesDamage) {
        const damage = Vitals.fallDamage(player.lastLandingImpact);
        if (damage > 0) hurt(state, damage, 'fall');
      }
    }

    // Footsteps
    state.stepDistance += player.distanceTravelled;
    player.distanceTravelled = 0;
    if (player.onGround && state.stepDistance > 2.1) {
      state.stepDistance = 0;
      const below = state.logic?.get(Math.floor(player.pos.x), Math.floor(player.pos.y) - 1, Math.floor(player.pos.z));
      emitEvent(state, { type: 'step', blockId: below ?? BLOCK.grass });
    }

    // Drowning
    if (eyeBlock === BLOCK.water && state.policy.takesDamage) {
      state.underwaterSeconds += dt;
      if (state.underwaterSeconds > 12) {
        state.underwaterSeconds = 10;
        hurt(state, 1, 'drowning');
      }
    } else {
      state.underwaterSeconds = 0;
    }

    // Held actions
    state.attackCooldown = Math.max(0, state.attackCooldown - dt);
    updateBreaking(state, dt);
    if (state.actions.placeHeld) {
      state.placeTimer -= dt;
      if (state.placeTimer <= 0) {
        placeOnce(state, 'held-repeat');
        state.placeTimer = CONFIG.interact.placeRepeat / 1000;
      }
    }

    // Clock, vitals, mobs
    const phase = state.clock.advance(dt);
    if (phase) emitEvent(state, { type: 'day-phase', phase });
    if (state.policy.hungerTicks) {
      const exertion = state.input.sprintHeld ? 1 : state.actions.breakHeld ? 0.5 : 0.15;
      const starved = state.vitals.tick(dt, exertion);
      if (starved > 0) emitEvent(state, { type: 'hurt', amount: starved, cause: 'starvation' });
      if (state.vitals.dead) die(state, 'starvation');
    }
    if (state.mobs) {
      const events = state.mobs.update(dt, {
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
      });
      for (const event of events) {
        // MobSystem also returns a hurt event mirroring damagePlayer;
        // damage is applied in the callback, so don't double-emit hurt.
        if (event.type === 'hurt') continue;
        emitEvent(state, event);
      }
    }

    // Batch 1 systems
    state.shieldCooldown = Math.max(0, state.shieldCooldown - dt);
    state.fluids?.update(dt);
    for (const [, entity] of state.entities.entries()) {
      if (entity.kind === 'furnace') tickFurnace(entity, dt);
    }
    state.farmTimer += dt;
    if (state.farmTimer >= 5) {
      state.farmTimer = 0;
      if (state.logic) tickAllCrops(state.logic, state.entities, () => state.rng.world.next());
    }
    if (feetBlock === BLOCK.lava || eyeBlock === BLOCK.lava) {
      state.lavaTimer += dt;
      if (state.lavaTimer >= 0.5 && state.policy.takesDamage) {
        state.lavaTimer = 0;
        hurt(state, 2, 'lava');
      }
    } else state.lavaTimer = 0;
    updateArrows(state, dt);
    // Pickups (death drops / overflow): walk over to collect.
    for (let i = state.pickups.length - 1; i >= 0; i--) {
      const pickup = state.pickups[i];
      if (!pickup) continue;
      const d = Math.hypot(pickup.pos.x - player.pos.x, pickup.pos.y - player.pos.y, pickup.pos.z - player.pos.z);
      if (d < 1.8) {
        const left = state.bag.inventory.add(pickup.stack.itemId, pickup.stack.count);
        if (left < pickup.stack.count)
          emitEvent(state, { type: 'item-gained', itemId: pickup.stack.itemId, count: pickup.stack.count - left });
        if (left <= 0) state.pickups.splice(i, 1);
        else pickup.stack = { itemId: pickup.stack.itemId, count: left };
        state.save.markDirty();
      }
    }
    if (state.chunked) {
      state.chunked.ensureChunksAround(player.pos.x, player.pos.z, 4, 3);
      syncWindow(state);
    }

    // Autosave
    state.autosaveTimer += dt;
    if (state.save.dirty && state.autosaveTimer > 5) {
      state.autosaveTimer = 0;
      void saveNow(state);
    }
  } else {
    state.input.consumeLook();
    if (state.panels.panel && state.session.playing) {
      state.fluids?.update(dt);
      for (const [, entity] of state.entities.entries()) {
        if (entity.kind === 'furnace') tickFurnace(entity, dt);
      }
    }
  }
}
