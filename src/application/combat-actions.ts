import { BLOCKS, blockDef } from '../config/blocks';
import { itemDef } from '../config/items';
import { bowCanFire, bowDrawPower, createArrowFromLook } from '../domain/combat';
import { aim, mobInCrosshair } from './aiming';
import { emitEvent, emitHud, logAction } from './events';
import type { GameState } from './game-state';
import { ATTACK_COOLDOWN_SECONDS, MOB_DEATH_PARTICLE_COLOR, MOB_DEATH_PARTICLE_COUNT } from './game-tuning';
import { recordMobDamage } from './mob-health-input';
import { damageSelectedTool, selectedItemId } from './player-actions';

export function fireBow(state: GameState): void {
  const start = state.actions.takeBowDrawStart();
  const player = state.player;
  if (start === null || !player) return;
  const power = bowDrawPower((performance.now() - start) / 1000);
  if (!bowCanFire(power)) return;
  if (state.policy.consumesInventory) {
    if (!state.bag.inventory.has('arrow')) {
      emitEvent(state, { type: 'objective', id: 'bow', text: 'No arrows — craft some from sticks and gravel.' });
      return;
    }
    state.bag.inventory.remove('arrow', 1);
    if (damageSelectedTool(state.bag)) emitEvent(state, { type: 'ui-click' });
  }
  state.arrows.push(createArrowFromLook(player.eyePosition, player.yaw, player.pitch, power, 'player'));
  state.rendering?.viewModel.swing();
  emitHud(state);
}

export function attackOrStartBreak(state: GameState, source = 'unknown'): void {
  if (state.session.isPaused) {
    logAction(state, 'break', 'paused', source);
    return;
  }
  if (state.session.isDead) {
    logAction(state, 'break', 'dead', source);
    return;
  }
  state.audio.unlock();
  state.rendering?.viewModel.swing();
  if (state.attackCooldown > 0) {
    logAction(state, 'attack', 'cooldown', source);
    return;
  }
  const mob = mobInCrosshair(state);
  if (mob && state.mobs && state.player) {
    state.attackCooldown = ATTACK_COOLDOWN_SECONDS;
    const toolId = selectedItemId(state.bag);
    const tool = toolId ? itemDef(toolId) : undefined;
    const damage = tool?.tool === 'sword' ? 3 + tool.tier * 2 : (tool?.damage ?? 2);
    const result = state.mobs.hurt(mob.id, damage, state.player.pos, state.rng.combat);
    logAction(state, 'attack', result ? 'success' : 'blocked', `${source} ${mob.kind}`);
    if (result) {
      recordMobDamage(state.mobDamageById, { mobId: mob.id, amount: damage, nowMs: performance.now() });
      for (const event of result.events) emitEvent(state, event);
      if (result.died) {
        emitEvent(state, { type: 'mob-died', kind: mob.kind });
        if (state.policy.collectsDrops) {
          for (const drop of result.drops) {
            state.bag.inventory.add(drop.itemId, drop.count);
            emitEvent(state, { type: 'item-gained', itemId: drop.itemId, count: drop.count });
          }
        }
        state.rendering?.particles.burst(mob.pos, MOB_DEATH_PARTICLE_COLOR, MOB_DEATH_PARTICLE_COUNT);
      }
    }
    emitHud(state);
    return;
  }
  const hit = aim(state);
  if (!hit) {
    logAction(state, 'break', 'no-target', source);
  } else if (!Number.isFinite(blockDef(hit.blockId)?.hardness ?? Number.NaN)) {
    logAction(state, 'break', 'unbreakable', `${source} ${BLOCKS[hit.blockId]?.name ?? hit.blockId}`);
  } else {
    logAction(state, 'break', 'started', `${source} ${BLOCKS[hit.blockId]?.name ?? hit.blockId}`);
  }
}
