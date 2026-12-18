import { CONFIG, INVENTORY_CAPACITY } from '../config/config';
import {
  bodyTarget,
  damageAfterArmor,
  damageArmorSet,
  damageTool,
  facingFromYaw,
  planDeathDrops,
  resolveShieldBlock,
  stepArrow,
  totalArmorPoints,
  type ArrowProjectile,
} from '../domain/combat';
import { Inventory } from '../domain/inventory';
import { isSolid } from './aiming';
import { emitEvent, emitHud, grant, logEvent } from './events';
import type { GameState } from './game-state';
import { MOB_DEATH_PARTICLE_COLOR, MOB_DEATH_PARTICLE_COUNT } from './game-tuning';
import { recordMobDamage } from './mob-health-input';
import { saveNow } from './save-game';

export function updateArrows(state: GameState, dtSeconds: number): void {
  if (state.arrows.length === 0 || !state.player) return;
  const player = state.player;
  const next: ArrowProjectile[] = [];
  for (const arrow of state.arrows) {
    const targets =
      arrow.ownerId === 'player'
        ? (state.mobs?.all().map((m) => bodyTarget(m.id, m.pos, m.def.width, m.def.height)) ?? [])
        : [bodyTarget('player', player.pos, CONFIG.player.width, CONFIG.player.height)];
    const { arrow: moved, hit } = stepArrow(arrow, dtSeconds, {
      isSolid: (x, y, z) => isSolid(state, x, y, z),
      targets,
    });
    if (!hit) {
      next.push(moved);
      continue;
    }
    if (hit.kind === 'target' && typeof hit.targetId === 'number' && arrow.ownerId === 'player' && state.mobs) {
      const mob = state.mobs.all().find((m) => m.id === hit.targetId);
      const result = state.mobs.hurt(hit.targetId, hit.damage, moved.pos, state.rng.combat);
      if (result) {
        recordMobDamage(state.mobDamageById, { mobId: hit.targetId, amount: hit.damage, nowMs: performance.now() });
        for (const event of result.events) emitEvent(state, event);
        if (result.died && mob) {
          emitEvent(state, { type: 'mob-died', kind: mob.kind });
          if (state.policy.collectsDrops) for (const drop of result.drops) grant(state, drop.itemId, drop.count);
          state.rendering?.particles.burst(mob.pos, MOB_DEATH_PARTICLE_COLOR, MOB_DEATH_PARTICLE_COUNT);
        }
      }
    } else if (hit.kind === 'target' && state.policy.takesDamage) {
      hurt(state, hit.damage, 'arrow', moved.pos);
    }
  }
  state.arrows = next;
}

export function hurt(
  state: GameState,
  amount: number,
  cause: string,
  from?: { x: number; y: number; z: number },
): void {
  if (state.session.isDead || !state.player) return;
  let incoming = amount;
  const selectedId = state.bag.hotbar[state.bag.selectedSlot];
  if (from && selectedId === 'shield' && state.actions.isPlaceHeld && state.shieldCooldown <= 0) {
    const shieldStack = state.bag.inventory.slots.find((st) => st?.itemId === 'shield') ?? {
      itemId: 'shield',
      count: 1,
    };
    const result = resolveShieldBlock({
      amount: incoming,
      blocking: true,
      shield: shieldStack,
      defenderPos: state.player.pos,
      defenderFacing: facingFromYaw(state.player.yaw),
      attackerPos: from,
      cooldownRemaining: state.shieldCooldown,
    });
    if (result.blocked) {
      const worn = damageTool(shieldStack, result.shieldDurabilityCost);
      const idx = state.bag.inventory.slots.findIndex((st) => st?.itemId === 'shield');
      if (idx >= 0) state.bag.inventory.slots[idx] = worn.stack;
      state.shieldCooldown = result.cooldownSeconds;
      emitEvent(state, { type: 'ui-click' });
      emitHud(state);
      return;
    }
  }
  if (cause !== 'fall' && cause !== 'drowning' && cause !== 'starvation') {
    incoming = damageAfterArmor(incoming, totalArmorPoints(state.armor));
    if (incoming < amount) state.armor = damageArmorSet(state.armor, 1).armor;
  }
  const dealt = state.vitals.damage(incoming);
  if (dealt <= 0) return;
  state.lastDamage = { amount: dealt, cause, sourcePos: from ? { ...from } : null, atMs: performance.now() };
  emitEvent(state, { type: 'hurt', amount: dealt, cause });
  emitHud(state);
  if (state.vitals.dead) die(state, cause);
}

export function die(state: GameState, cause: string): void {
  if (!state.session.send({ type: 'die' })) return;
  state.deathCause = cause;
  state.actions.clear(); // no stale bow draw / crack on the death screen
  logEvent(state, { kind: 'note', message: `died: ${cause}` });
  if (state.policy.dropsInventoryOnDeath && state.player) {
    const plan = planDeathDrops(state.bag.inventory.slots, state.armor, state.settings.keepInventory ? 'keep' : 'drop');
    for (const stack of plan.dropped) state.pickups.push({ pos: { ...state.player.pos }, stack });
    state.bag.inventory = Inventory.deserialize(plan.keptSlots, INVENTORY_CAPACITY);
    state.armor = plan.keptArmor;
  }
  state.controls?.touch.reset();
  state.controls?.desktop.reset();
  state.controls?.desktop.releasePointerLock();
  state.input.resetAll();
  emitEvent(state, { type: 'died', cause });
  void saveNow(state);
  emitHud(state);
}
