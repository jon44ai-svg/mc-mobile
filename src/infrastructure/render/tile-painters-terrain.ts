// Procedural tile painters: terrain/nature tiles (pure, deterministic).

export type Rgba = readonly [number, number, number, number];
export type TilePainter = (px: number, py: number, noise: (salt: number) => number) => Rgba;

export const rgb = (hex: number, alpha = 255): Rgba => [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff, alpha];

/** Scale brightness by `f` (keeps alpha). */
export const shade = (c: Rgba, f: number): Rgba => [
  Math.min(255, Math.round(c[0] * f)),
  Math.min(255, Math.round(c[1] * f)),
  Math.min(255, Math.round(c[2] * f)),
  c[3],
];

export const pick = (palette: readonly Rgba[], n: number): Rgba =>
  palette[Math.min(palette.length - 1, Math.floor(n * palette.length))] ?? palette[0] ?? [255, 0, 255, 255];

/** Base colour with per-pixel brightness jitter in [1-amt, 1+amt]. */
export const noisy =
  (base: Rgba, amt: number): TilePainter =>
  (_px, _py, noise) =>
    shade(base, 1 - amt + noise(1) * amt * 2);

export const dirtPainter: TilePainter = (px, py, noise) => {
  const base = noisy(rgb(0x8a5f3c), 0.16)(px, py, noise);
  return noise(7) > 0.92 ? shade(base, 0.72) : base;
};

export const stonePainter: TilePainter = (px, py, noise) => {
  const base = noisy(rgb(0x8d8d8d), 0.1)(px, py, noise);
  // Faint horizontal strata / cracks.
  return py % 5 === 4 && noise(3) > 0.35 ? shade(base, 0.82) : base;
};

export const orePainter =
  (gem: number): TilePainter =>
  (px, py, noise) => {
    // Deterministic 2x2-ish clusters at fixed spots, stone elsewhere.
    const clusters: readonly (readonly [number, number])[] = [
      [3, 4],
      [10, 2],
      [6, 10],
      [12, 12],
      [2, 13],
    ];
    for (const [cx, cy] of clusters) {
      const d = Math.abs(px - cx) + Math.abs(py - cy);
      if (d === 0 || (d === 1 && noise(11) > 0.45)) return shade(rgb(gem), 0.85 + noise(12) * 0.4);
    }
    return stonePainter(px, py, noise);
  };

export const grassTopPainter: TilePainter = (px, py, noise) => {
  const base = noisy(rgb(0x71b84e), 0.14)(px, py, noise);
  return noise(5) > 0.9 ? shade(base, 1.18) : noise(6) > 0.93 ? shade(base, 0.78) : base;
};

export const grassSidePainter: TilePainter = (px, py, noise) => {
  // Dirt with a jagged grass fringe hanging from the top edge.
  const fringe = 3 + Math.floor(noise(21 + px) * 3);
  if (py < fringe) return shade(rgb(0x5da344), 0.88 + noise(2) * 0.28);
  if (py === fringe && noise(22) > 0.5) return shade(rgb(0x5da344), 0.8);
  return dirtPainter(px, py, noise);
};

export const sandPainter: TilePainter = (px, py, noise) => {
  const base = noisy(rgb(0xe3d69b), 0.07)(px, py, noise);
  return noise(8) > 0.94 ? shade(base, 0.88) : base;
};

export const logTopPainter: TilePainter = (px, py, noise) => {
  const ring = Math.max(Math.abs(px - 7.5), Math.abs(py - 7.5));
  if (ring > 7) return shade(rgb(0x6b4f2a), 0.9 + noise(2) * 0.2); // bark edge
  return shade(rgb(Math.floor(ring) % 2 === 0 ? 0xc4a468 : 0xa9874f), 0.94 + noise(3) * 0.12);
};

export const logSidePainter: TilePainter = (px, py, noise) => {
  const stripe = px % 4 === 0 ? 0.68 : px % 4 === 2 ? 1.08 : 0.92;
  return shade(rgb(0x6b4f2a), stripe * (0.9 + noise(4 + py) * 0.2));
};

export const leavesPainter: TilePainter = (_px, _py, noise) => {
  if (noise(31) < 0.16) return [0, 0, 0, 0]; // cutout holes
  return pick([rgb(0x2c5c21), rgb(0x356b27), rgb(0x3f7d2e), rgb(0x4c9140)], noise(32));
};

export const snowPainter: TilePainter = (px, py, noise) => {
  const base = noisy(rgb(0xf2f7f7), 0.035)(px, py, noise);
  return noise(9) > 0.95 ? rgb(0xdcecf2) : base;
};

export const glassPainter: TilePainter = (px, py, noise) => {
  const border = px === 0 || py === 0 || px === 15 || py === 15;
  if (border) return rgb(0xdff4f7, 235);
  // Diagonal shine streak.
  if (px - py === 4 || px - py === 5) return rgb(0xffffff, 90);
  return rgb(0xc4e8ec, 28 + Math.floor(noise(2) * 14));
};

export const waterPainter: TilePainter = (px, py, noise) => {
  const wave = (py + Math.floor(Math.sin((px / 16) * Math.PI * 2) * 1.5)) % 6 === 0;
  const base = shade(rgb(0x2f6fd6, 195), 0.92 + noise(3) * 0.16);
  return wave ? shade(base, 1.22) : base;
};

export const gravelPainter: TilePainter = (_px, _py, noise) =>
  pick([rgb(0x7a716c), rgb(0x8a817c), rgb(0x6a615c), rgb(0x9c8a76), rgb(0x5c5652)], noise(41));

export const coalOrePainter: TilePainter = orePainter(0x2b2b2b);

export const ironOrePainter: TilePainter = orePainter(0xd8af93);

export const goldOrePainter: TilePainter = orePainter(0xf2d24b);

export const diamondOrePainter: TilePainter = orePainter(0x5fe8e0);

export const flowerPainter: TilePainter = (px, py, noise) => {
  // Transparent background; stem + leaves below, petals up top.
  if (py >= 8 && px >= 7 && px <= 8) return shade(rgb(0x3f7d2e), 0.9 + noise(2) * 0.2);
  if ((py === 11 && px >= 4 && px <= 6) || (py === 12 && px >= 9 && px <= 11)) return rgb(0x4c9140);
  const dx = px - 7.5;
  const dy = py - 4;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1.8) return rgb(0xffd94f); // centre
  if (d < 4.2 && noise(51) > 0.18) return shade(rgb(0xe84f6f), 0.9 + noise(52) * 0.25); // petals
  return [0, 0, 0, 0];
};

export const bedrockPainter: TilePainter = (px, py, noise) => {
  // High-contrast blotches: coarse cells, fine noise inside.
  const cell = noise(71 + Math.floor(px / 4) * 17 + Math.floor(py / 4) * 131);
  return shade(rgb(cell > 0.5 ? 0x4a4a4a : 0x232323), 0.85 + noise(72) * 0.3);
};

export const clayPainter: TilePainter = (_px, py, noise) =>
  shade(rgb(0x98a0b0), 0.95 + noise(2) * 0.09 + (py % 6 === 5 ? -0.06 : 0));

export const mudPainter: TilePainter = (_px, _py, noise) => shade(rgb(0x4f3d2e), 0.88 + noise(2) * 0.24);

export const jungleLogPainter: TilePainter = (px, py, noise) =>
  shade(rgb(0x5c4a2a), (px % 4 === 0 ? 0.68 : 0.95) * (0.9 + noise(4 + py) * 0.2));

export const jungleLeavesPainter: TilePainter = (_px, _py, noise) =>
  noise(31) < 0.14 ? [0, 0, 0, 0] : pick([rgb(0x1f5c24), rgb(0x276b2b), rgb(0x2e7d32)], noise(32));

export const acaciaLogPainter: TilePainter = (px, py, noise) =>
  shade(rgb(0x7a6a5c), (px % 4 === 0 ? 0.7 : 0.98) * (0.9 + noise(4 + py) * 0.2));

export const acaciaLeavesPainter: TilePainter = (_px, _py, noise) =>
  noise(31) < 0.18 ? [0, 0, 0, 0] : pick([rgb(0x4c7a2a), rgb(0x5c8a32), rgb(0x6a9a3a)], noise(32));
