import { MOB_HEALTH_BAR_VISIBLE_MS } from '../config/health';
import { projectToScreen, type CameraView } from '../domain/combat';
import type { Vec3 } from '../domain/contracts';
import type { Mob } from '../domain/entities';
import { mobInCrosshair } from './aiming';
import type { GameState } from './game-state';
import type { HudMobInput } from './hud-builder';

/**
 * Mob health-bar wiring: per-mob last-hit tracking (recorded where
 * mobs.hurt is called — melee in combat-actions, arrows in damage)
 * plus the HudMobInput snapshot emitHud feeds the HUD builder.
 * Visibility/capping stays in hud-builder + domain/combat/mob-health.
 */

export interface MobDamageRecord {
  readonly lastDamagedAtMs: number;
  readonly lastDamageAmount: number;
}

export type MobDamageById = Map<number, MobDamageRecord>;

/** Record a landed hit on a mob; call only when mobs.hurt landed. */
export function recordMobDamage(
  records: MobDamageById,
  hit: { readonly mobId: number; readonly amount: number; readonly nowMs: number },
): void {
  if (!Number.isFinite(hit.amount) || hit.amount <= 0) return;
  records.set(hit.mobId, { lastDamagedAtMs: hit.nowMs, lastDamageAmount: hit.amount });
}

/** Drop records for dead/despawned mobs and hits past the bar window. */
export function pruneMobDamage(records: MobDamageById, liveMobIds: ReadonlySet<number>, nowMs: number): void {
  for (const [mobId, record] of records) {
    if (!liveMobIds.has(mobId) || nowMs - record.lastDamagedAtMs > MOB_HEALTH_BAR_VISIBLE_MS) {
      records.delete(mobId);
    }
  }
}

export interface MobHealthInputParams {
  readonly mobs: readonly Mob[];
  /** Mob under the crosshair (mobInCrosshair), or null. */
  readonly aimedMobId: number | null;
  readonly damageById: ReadonlyMap<number, MobDamageRecord>;
  /** Null before the player/renderer exist: bars stay unprojected. */
  readonly view: CameraView | null;
  readonly playerPos: Vec3 | null;
}

function distanceFrom(playerPos: Vec3 | null, head: Vec3): number {
  return playerPos ? Math.hypot(head.x - playerPos.x, head.y - playerPos.y, head.z - playerPos.z) : 0;
}

/** Map live mobs to HUD bar inputs, projecting each mob's head. */
export function buildMobHealthInputs(params: MobHealthInputParams): readonly HudMobInput[] {
  const { mobs, aimedMobId, damageById, view, playerPos } = params;
  return mobs.map((mob) => {
    const head: Vec3 = { x: mob.pos.x, y: mob.pos.y + mob.def.height, z: mob.pos.z };
    const projected = view ? projectToScreen(head, view) : null;
    const damage = damageById.get(mob.id);
    return {
      id: mob.id,
      kind: mob.kind,
      health: mob.health,
      maxHealth: mob.maxHealth,
      hostile: mob.hostile,
      aimed: mob.id === aimedMobId,
      screenX: projected?.x ?? null,
      screenY: projected?.y ?? null,
      distanceBlocks: projected?.distanceBlocks ?? distanceFrom(playerPos, head),
      lastDamagedAtMs: damage?.lastDamagedAtMs ?? null,
      lastDamageAmount: damage?.lastDamageAmount ?? null,
    };
  });
}

const DEGREES_PER_RADIAN = 180;

/** emitHud's mob-bar snapshot: prune stale hits, project via camera. */
export function mobHealthInputsForState(state: GameState, nowMs: number): readonly HudMobInput[] {
  const mobs = state.mobs?.all() ?? [];
  pruneMobDamage(state.mobDamageById, new Set(mobs.map((mob) => mob.id)), nowMs);
  const camera = state.rendering?.camera;
  const player = state.player;
  return buildMobHealthInputs({
    mobs,
    aimedMobId: mobInCrosshair(state)?.id ?? null,
    damageById: state.mobDamageById,
    view:
      camera && player
        ? {
            eye: player.eyePosition,
            yaw: player.yaw,
            pitch: player.pitch,
            fovRad: (camera.fov * Math.PI) / DEGREES_PER_RADIAN,
            aspect: camera.aspect,
          }
        : null,
    playerPos: player ? player.pos : null,
  });
}
