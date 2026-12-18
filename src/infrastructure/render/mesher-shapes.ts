// Partial-block shape boxes + shading curves (pure data/functions).

/** AO level 0 (fully occluded) .. 3 (open) -> brightness multiplier. */
export const AO_CURVE: readonly number[] = [0.45, 0.65, 0.83, 1.0];

// Must match domain/lighting.ts lightBrightness; duplicated to keep the
// kernel import-free for the worker seam.
export const LIGHT_CURVE: readonly number[] = Array.from({ length: 16 }, (_, level) =>
  level === 0 ? 0.08 : 0.08 + 0.92 * Math.pow(level / 15, 1.6),
);

/** Numeric shape codes (typed-array friendly); unknown shapes = cube. */
export const SHAPE_CODE: Readonly<Record<string, number>> = Object.freeze({
  cube: 0,
  cross: 1,
  crop: 1,
  slab: 2,
  stairs: 3,
  fence: 4,
  door: 5,
  trapdoor: 6,
  bed: 7,
  ladder: 8,
  sign: 9,
});
export const SHAPE_CUBE = 0;
export const SHAPE_CROSS = 1;
export const SHAPE_FENCE = 4;

/** Partial-box extents [x0,y0,z0,x1,y1,z1] within the unit cell. */
export type Box = readonly [number, number, number, number, number, number];

/**
 * Boxes for a partial shape. Orientation is fixed (no facing data in
 * the voxel grid yet): stairs ascend toward +z, door/ladder panels
 * sit against the -z edge, trapdoor is a top slab. Fence rails reach
 * toward fence/opaque neighbours (standalone fence gets x-axis rails).
 */
export function shapeBoxes(code: number, connect: readonly boolean[]): readonly Box[] {
  switch (code) {
    case 2: // slab: bottom half
      return [[0, 0, 0, 1, 0.5, 1]];
    case 3: // stairs: full bottom step + raised back step
      return [
        [0, 0, 0, 1, 0.5, 1],
        [0, 0.5, 0.5, 1, 1, 1],
      ];
    case 4: {
      // fence / fence gate: centre post + two rails per connection.
      const boxes: Box[] = [[0.375, 0, 0.375, 0.625, 1, 0.625]];
      // connect: [-x, +x, -z, +z]
      const dirs = connect.some(Boolean) ? connect : [true, true, false, false];
      for (const [y0, y1] of [
        [0.375, 0.5625],
        [0.6875, 0.875],
      ] as const) {
        if (dirs[0]) boxes.push([0, y0, 0.4375, 0.5, y1, 0.5625]);
        if (dirs[1]) boxes.push([0.5, y0, 0.4375, 1, y1, 0.5625]);
        if (dirs[2]) boxes.push([0.4375, y0, 0, 0.5625, y1, 0.5]);
        if (dirs[3]) boxes.push([0.4375, y0, 0.5, 0.5625, y1, 1]);
      }
      return boxes;
    }
    case 5: // door: thin panel
      return [[0, 0, 0, 1, 1, 0.1875]];
    case 6: // trapdoor: thin top slab
      return [[0, 0.8125, 0, 1, 1, 1]];
    case 7: // bed: low box
      return [[0, 0, 0, 1, 0.5625, 1]];
    case 8: // ladder: thin panel
      return [[0, 0, 0, 1, 1, 0.125]];
    case 9: // sign: board + post
      return [
        [0.0625, 0.375, 0.4375, 0.9375, 0.875, 0.5625],
        [0.4375, 0, 0.4375, 0.5625, 0.375, 0.5625],
      ];
    default:
      return [[0, 0, 0, 1, 1, 1]];
  }
}
