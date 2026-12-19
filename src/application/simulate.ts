import { BLOCK } from '../config/blocks';
import { CONFIG } from '../config/config';
import { tickAllCrops } from '../domain/farming';
import { isClimbing, tickFurnace } from '../domain/interact';
import type { Player } from '../domain/player';
import { takePendingDrownDamage } from '../domain/swim-air';
import { Vitals } from '../domain/vitals';
import { blockAt, clampPlayerToExtent, liquidSurfaceY } from './aiming';
import { updateBreaking } from './break-block';
import { die, hurt, updateArrows } from './damage';
import { emitEvent, syncWindow } from './events';
import type { GameState } from './game-state';
import {
  AUTOSAVE_INTERVAL_SECONDS,
  CROP_TICK_INTERVAL_SECONDS,
  EXERTION_BREAKING,
  EXERTION_IDLE,
  EXERTION_SPRINT,
  FRAME_CHUNK_LOAD_BUDGET,
  JUMP_VELOCITY_THRESHOLD,
  LANDING_IMPACT_THRESHOLD,
  LAVA_DAMAGE,
  LAVA_DAMAGE_INTERVAL_SECONDS,
  STEP_DISTANCE_BLOCKS,
  streamChunkRadius,
} from './game-tuning';
import { placeOnce } from './place-block';
import { saveNow } from './save-game';
import { collectPickups, updateMobs } from './world-systems';

export function simulate(state: GameState, player: Player, dtSeconds: number): void {
  if (state.session.isPlaying && !state.panels.panel) {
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
    player.update(dtSeconds, state.input.move, jumpHeld, {
      sprint: state.input.sprintHeld,
      fly: state.isFlying,
      downHeld: state.input.downHeld,
      inLiquid: inLiquid && !climbing,
      headInLiquid: eyeBlock === BLOCK.water,
      liquidSurfaceY: liquidSurfaceY(state.logic, player.pos),
      takesDamage: state.policy.takesDamage,
      climbing,
    });
    if (jumpHeld && !wasGrounded && player.vel.y > JUMP_VELOCITY_THRESHOLD) emitEvent(state, { type: 'jumped' });
    if (player.lastLandingImpact > LANDING_IMPACT_THRESHOLD) {
      emitEvent(state, { type: 'landed', impact: player.lastLandingImpact });
      if (state.policy.takesDamage) {
        const damage = Vitals.fallDamage(player.lastLandingImpact);
        if (damage > 0) hurt(state, damage, 'fall');
      }
    }

    state.stepDistance += player.distanceTravelled;
    player.distanceTravelled = 0;
    if (player.onGround && state.stepDistance > STEP_DISTANCE_BLOCKS) {
      state.stepDistance = 0;
      const below = state.logic?.get(Math.floor(player.pos.x), Math.floor(player.pos.y) - 1, Math.floor(player.pos.z));
      emitEvent(state, { type: 'step', blockId: below ?? BLOCK.grass });
    }

    // Air/drowning cadence lives in domain/swim-air (ticked inside
    // player.update); apply whatever accrued. No second drown timer.
    const drownDamage = takePendingDrownDamage(player.swim);
    if (drownDamage > 0 && state.policy.takesDamage) hurt(state, drownDamage, 'drowning');

    state.attackCooldown = Math.max(0, state.attackCooldown - dtSeconds);
    updateBreaking(state, dtSeconds);
    if (state.actions.isPlaceHeld) {
      state.placeTimer -= dtSeconds;
      if (state.placeTimer <= 0) {
        placeOnce(state, 'held-repeat');
        state.placeTimer = CONFIG.interact.placeRepeat / 1000;
      }
    }

    const phase = state.clock.advance(dtSeconds);
    if (phase) emitEvent(state, { type: 'day-phase', phase });
    if (state.policy.doesHungerTick) {
      const exertion = state.input.sprintHeld
        ? EXERTION_SPRINT
        : state.actions.isBreakHeld
          ? EXERTION_BREAKING
          : EXERTION_IDLE;
      const starved = state.vitals.tick(dtSeconds, exertion);
      if (starved > 0) {
        state.lastDamage = { amount: starved, cause: 'starvation', sourcePos: null, atMs: performance.now() };
        emitEvent(state, { type: 'hurt', amount: starved, cause: 'starvation' });
      }
      if (state.vitals.dead) die(state, 'starvation');
    }
    updateMobs(state, player, dtSeconds);
    state.shieldCooldown = Math.max(0, state.shieldCooldown - dtSeconds);
    state.fluids?.update(dtSeconds);
    for (const [, entity] of state.entities.entries()) {
      if (entity.kind === 'furnace') tickFurnace(entity, dtSeconds);
    }
    state.farmTimer += dtSeconds;
    if (state.farmTimer >= CROP_TICK_INTERVAL_SECONDS) {
      state.farmTimer = 0;
      if (state.logic) tickAllCrops(state.logic, state.entities, () => state.rng.world.next());
    }
    if (feetBlock === BLOCK.lava || eyeBlock === BLOCK.lava) {
      state.lavaTimer += dtSeconds;
      if (state.lavaTimer >= LAVA_DAMAGE_INTERVAL_SECONDS && state.policy.takesDamage) {
        state.lavaTimer = 0;
        hurt(state, LAVA_DAMAGE, 'lava');
      }
    } else state.lavaTimer = 0;
    updateArrows(state, dtSeconds);
    collectPickups(state, player);
    clampPlayerToExtent(player);
    if (state.chunked && state.world) {
      // Radius from the loaded window diameter: a render-distance
      // settings change applies on the next world load, not mid-game.
      state.chunked.ensureChunksAround(
        player.pos.x,
        player.pos.z,
        streamChunkRadius(state.world.sx),
        FRAME_CHUNK_LOAD_BUDGET,
      );
      syncWindow(state);
    }

    state.autosaveTimer += dtSeconds;
    if (state.save.isDirty && state.autosaveTimer > AUTOSAVE_INTERVAL_SECONDS) {
      state.autosaveTimer = 0;
      void saveNow(state);
    }
  } else {
    state.input.consumeLook();
    if (state.panels.panel && state.session.isPlaying) {
      state.fluids?.update(dtSeconds);
      for (const [, entity] of state.entities.entries()) {
        if (entity.kind === 'furnace') tickFurnace(entity, dtSeconds);
      }
    }
  }
}
