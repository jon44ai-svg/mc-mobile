import { AIR, BLOCKS, blockDef } from '../config/blocks';
import { itemDef } from '../config/items';
import { harvest as harvestCrop, isCropBlock, seedDropForBreak } from '../domain/farming';
import { canCollectDrop } from '../domain/harvest';
import { assignHotbarItem } from '../domain/hotbar';
import { onBlockBroken } from '../domain/interact';
import type { RaycastHit } from '../domain/raycast';
import { aim, mobInCrosshair, settleColumn } from './aiming';
import { selectSlotAction } from './bag-actions';
import { attackOrStartBreak } from './combat-actions';
import { emitEvent, emitHud, grant, logAction } from './events';
import type { GameState } from './game-state';
import { BLOCK_BREAK_PARTICLE_COUNT } from './game-tuning';
import { damageSelectedTool, selectedItemId } from './player-actions';

export function breakOnce(state: GameState): void {
  // Discrete tap (HUD button): treat as a held break starting now.
  attackOrStartBreak(state, 'hud-tap');
  state.actions.holdBreak('hud');
  updateBreaking(state, 10); // creative/instant path completes; survival starts crack
  state.actions.releaseBreak('hud');
}

function completeBreak(state: GameState, hit: RaycastHit): void {
  const world = state.logic;
  if (!world) return;
  const def = blockDef(hit.blockId);
  if (!def || !Number.isFinite(def.hardness)) return;
  const cropDrops = isCropBlock(hit.blockId)
    ? harvestCrop(world, state.entities, hit.x, hit.y, hit.z, () => state.rng.world.next())
    : null;
  if (!cropDrops) world.set(hit.x, hit.y, hit.z, AIR);
  const spilled = onBlockBroken(state.entities, hit.x, hit.y, hit.z);
  state.fluids?.notifyChanged(hit.x, hit.y, hit.z);
  logAction(state, 'break', 'success', BLOCKS[hit.blockId]?.name ?? String(hit.blockId));
  settleColumn(state, hit.x, hit.y + 1, hit.z);
  state.rendering?.particles.burstBlock(
    { x: hit.x + 0.5, y: hit.y + 0.5, z: hit.z + 0.5 },
    hit.blockId,
    BLOCK_BREAK_PARTICLE_COUNT,
  );
  emitEvent(state, { type: 'block-broken', x: hit.x, y: hit.y, z: hit.z, blockId: hit.blockId });
  if (state.policy.collectsDrops) {
    for (const stack of spilled) grant(state, stack.itemId, stack.count);
    if (cropDrops) for (const stack of cropDrops) grant(state, stack.itemId, stack.count);
    const seed = seedDropForBreak(hit.blockId, () => state.rng.world.next());
    if (seed) grant(state, seed.itemId, seed.count);
  }
  if (state.policy.collectsDrops && def.drop && !cropDrops) {
    const toolId = selectedItemId(state.bag);
    const tool = toolId ? itemDef(toolId) : undefined;
    const tierOk = canCollectDrop(def, tool);
    if (tierOk) {
      state.bag.inventory.add(def.drop, 1);
      emitEvent(state, { type: 'item-gained', itemId: def.drop, count: 1 });
      // If the selected slot cannot place (e.g. survival Grass x0), switch
      // to the block just collected so the next place attempt works
      // instead of silently failing on an empty slot.
      const selectedId = state.bag.hotbar[state.bag.selectedSlot];
      const selectedDef = selectedId ? itemDef(selectedId) : undefined;
      const selectedUsable =
        selectedId !== null &&
        selectedId !== undefined &&
        selectedDef?.blockId !== null &&
        selectedDef?.blockId !== undefined &&
        state.bag.inventory.has(selectedId);
      if (!selectedUsable) {
        // Starter-kit hotbar (pickaxe + apple) has no block shortcut yet:
        // assign the collected block to the first empty slot so it can be
        // placed immediately, instead of leaving selection on the tool.
        let slot = state.bag.hotbar.indexOf(def.drop);
        if (slot < 0) {
          slot = state.bag.hotbar.indexOf(null);
          if (slot >= 0) state.bag.hotbar = [...assignHotbarItem(state.bag.hotbar, slot, def.drop)];
        }
        if (slot >= 0 && slot !== state.bag.selectedSlot) selectSlotAction(state, slot);
      }
    }
    if (tool && tool.tool === def.tool && damageSelectedTool(state.bag)) emitEvent(state, { type: 'ui-click' });
  }
  state.actions.setCrack(null);
  emitHud(state);
}

export function updateBreaking(state: GameState, dtSeconds: number): void {
  if (!state.actions.isBreakHeld || !state.session.isPlaying) return;
  if (mobInCrosshair(state)) return;
  const hit = aim(state);
  if (!hit) {
    state.actions.setCrack(null);
    return;
  }
  const def = blockDef(hit.blockId);
  if (!def || !Number.isFinite(def.hardness)) {
    state.actions.setCrack(null);
    return;
  }
  if (state.policy.breaksInstantly) {
    completeBreak(state, hit);
    return;
  }
  let crack = state.actions.crack;
  if (!crack || crack.x !== hit.x || crack.y !== hit.y || crack.z !== hit.z) {
    crack = { x: hit.x, y: hit.y, z: hit.z, blockId: hit.blockId, progress: 0 };
    state.actions.setCrack(crack);
  }
  const toolId = selectedItemId(state.bag);
  const tool = toolId ? itemDef(toolId) : undefined;
  const speed = tool && tool.tool === def.tool ? tool.speed : 1;
  const before = crack.progress;
  crack.progress += dtSeconds / Math.max(0.05, def.hardness / speed);
  if (Math.floor(before * 5) !== Math.floor(crack.progress * 5)) {
    emitEvent(state, { type: 'block-crack', progress: Math.min(1, crack.progress) });
  }
  if (crack.progress >= 1) completeBreak(state, hit);
}
