// Cube face table: direction, shade, tile slot, corners.

export type Vec3Tuple = readonly [number, number, number];

export interface FaceDef {
  readonly dir: Vec3Tuple;
  readonly shade: number;
  /** Which tile slot: 0 top, 1 side, 2 bottom. */
  readonly slot: 0 | 1 | 2;
  readonly corners: readonly Vec3Tuple[];
}

// Corner order + winding carried over from the original whole-world
// mesher (verified outward-facing); indices are (0,1,2)(2,1,3) unless
// the AO diagonal flip swaps them.
export const FACES: readonly FaceDef[] = [
  {
    dir: [-1, 0, 0],
    shade: 0.72,
    slot: 1,
    corners: [
      [0, 1, 0],
      [0, 0, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
  },
  {
    dir: [1, 0, 0],
    shade: 0.72,
    slot: 1,
    corners: [
      [1, 1, 1],
      [1, 0, 1],
      [1, 1, 0],
      [1, 0, 0],
    ],
  },
  {
    dir: [0, -1, 0],
    shade: 0.5,
    slot: 2,
    corners: [
      [1, 0, 1],
      [0, 0, 1],
      [1, 0, 0],
      [0, 0, 0],
    ],
  },
  {
    dir: [0, 1, 0],
    shade: 1.0,
    slot: 0,
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [0, 1, 0],
      [1, 1, 0],
    ],
  },
  {
    dir: [0, 0, -1],
    shade: 0.85,
    slot: 1,
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
  },
  {
    dir: [0, 0, 1],
    shade: 0.85,
    slot: 1,
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ],
  },
];
