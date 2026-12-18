import type { ArrowProjectile } from '../combat';
import type { ILiquidProbe, ISolidityProbe, Vec3 } from '../contracts';
import type { Rng } from '../rng';
import type { Mob } from './mob';

export interface MobUpdateContext {
  readonly isSolid: ISolidityProbe;
  /** Feet Y of the surface at an integer voxel column, or null for void. */
  readonly surfaceY: (x: number, z: number) => number | null;
  /** Surface block id at a column; omitted = any surface counts as grass. */
  readonly surfaceBlockId?: (x: number, z: number) => number | null;
  readonly playerPos: Vec3;
  readonly isNight: boolean;
  readonly rng: Rng;
  /** Authoritative melee sink; the matching 'hurt' event is for audio/HUD only. */
  readonly damagePlayer?: (amount: number, from: Vec3, mob: Mob) => void;
  /** Ranged sink: caller owns the arrow from here. Omitted = ranged mobs melee. */
  readonly shootArrow?: (arrow: ArrowProjectile, mob: Mob) => void;
  /** Water probe for mob buoyancy; omitted = mobs sink (tests/legacy). */
  readonly liquidAt?: ILiquidProbe;
}
