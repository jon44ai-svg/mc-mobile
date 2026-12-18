import type { GameEvent, Vec3 } from '../contracts';
import type { Rng } from '../rng';
import type { ResolvedMobConfig } from './config';
import type { MobUpdateContext } from './context';
import { MOB_DEFS, PASSIVE_KINDS, type MobKind, type Temperament } from './defs';
import { EntityBody } from './entity-body';
import type { Mob } from './mob';
import type { MobSpawnPolicy } from './policy';

export interface SpawnDeps {
  readonly policy: MobSpawnPolicy;
  readonly cfg: ResolvedMobConfig;
  readonly countTemperament: (temperament: Temperament) => number;
  readonly spawn: (kind: MobKind, pos: Vec3, rng: Rng) => Mob;
}

const HOSTILE_SPAWN_TABLE: readonly MobKind[] = Object.freeze(['zombie', 'zombie', 'skeleton']);

export function trySpawnMob(deps: SpawnDeps, ctx: MobUpdateContext, events: GameEvent[]): void {
  const policy = deps.policy;
  const hostileTurn = ctx.isNight && policy.hostilesEnabled;
  const passiveTurn = !ctx.isNight && policy.passivesEnabled;
  if (!hostileTurn && !passiveTurn) return;
  if (hostileTurn && deps.countTemperament('hostile') >= deps.cfg.hostileCap) return;
  if (passiveTurn && deps.countTemperament('passive') >= deps.cfg.passiveCap) return;

  for (let attempt = 0; attempt < 8; attempt++) {
    const angle = ctx.rng.range(0, Math.PI * 2);
    const dist = ctx.rng.range(deps.cfg.minSpawnDistance, deps.cfg.maxSpawnDistance);
    // Floor to the voxel column: surface probes are integer-column contracts.
    const bx = Math.floor(ctx.playerPos.x + Math.cos(angle) * dist);
    const bz = Math.floor(ctx.playerPos.z + Math.sin(angle) * dist);
    const x = bx + 0.5;
    const z = bz + 0.5;
    const y = ctx.surfaceY(bx, bz);
    if (y === null) continue;
    if (passiveTurn && ctx.surfaceBlockId && ctx.surfaceBlockId(bx, bz) !== deps.cfg.grassBlockId) continue;
    const kind = hostileTurn ? (ctx.rng.pick(HOSTILE_SPAWN_TABLE) ?? 'zombie') : (ctx.rng.pick(PASSIVE_KINDS) ?? 'pig');
    const mobDef = MOB_DEFS[kind];
    const probe = new EntityBody({ x, y, z }, { width: mobDef.width, height: mobDef.height });
    if (probe.collides(x, y, z, ctx.isSolid)) continue;
    const mob = deps.spawn(kind, { x, y, z }, ctx.rng);
    events.push({ type: 'mob-spawned', kind: mob.kind });
    return;
  }
}

export function rollMobDrops(mob: Mob, roll: Rng): { itemId: string; count: number }[] {
  const drops: { itemId: string; count: number }[] = [];
  for (const entry of mob.def.drops) {
    if (entry.chance < 1 && !roll.chance(entry.chance)) continue;
    const existing = drops.find((d) => d.itemId === entry.itemId);
    if (existing) existing.count += entry.count;
    else drops.push({ itemId: entry.itemId, count: entry.count });
  }
  return drops;
}
