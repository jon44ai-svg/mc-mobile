import { BLOCK } from '../../config/blocks';

export { CLIMB_SPEED, climbVelocity, type ClimbIntent } from '../player';

/** True when a ladder occupies the feet or head voxel. */
export function isClimbing(blockAtFeet: number, blockAtHead?: number): boolean {
  return blockAtFeet === BLOCK.ladder || blockAtHead === BLOCK.ladder;
}
