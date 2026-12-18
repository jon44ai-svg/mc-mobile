// Procedural tile painters: crafted/built tiles (pure, deterministic).
import { rgb, shade } from './tile-painters-terrain';
import type { TilePainter } from './tile-painters-terrain';

export const planksPainter: TilePainter = (px, py, noise) => {
  if (py % 4 === 3) return rgb(0x7d5f36); // board seam
  const board = Math.floor(py / 4);
  const joint = (board * 7 + 5) % 16;
  if (px === joint) return rgb(0x8a6a3e); // butt joint
  return shade(rgb(0xb28a50), 0.9 + noise(4) * 0.18 + (py % 4 === 0 ? 0.06 : 0));
};

export const cobblePainter: TilePainter = (px, py, noise) => {
  // Rounded stones on an offset grid with dark mortar.
  const row = Math.floor(py / 5);
  const cx = (px + (row % 2) * 3) % 6;
  const cy = py % 5;
  if (cx === 0 || cy === 0) return shade(rgb(0x4f4f4f), 0.9 + noise(2) * 0.2);
  const edge = cx === 1 || cy === 1 ? 1.12 : cx === 5 || cy === 4 ? 0.78 : 1;
  return shade(rgb(0x7d7d7d), edge * (0.9 + noise(3) * 0.18));
};

export const brickPainter: TilePainter = (px, py, noise) => {
  const row = Math.floor(py / 4);
  if (py % 4 === 3) return rgb(0xb8a89c); // mortar
  const joint = (px + (row % 2) * 4) % 8;
  if (joint === 7) return rgb(0xb8a89c);
  return shade(rgb(0x9c4a36), 0.88 + noise(4) * 0.24);
};

export const torchPainter: TilePainter = (px, py, noise) => {
  if (py >= 6 && px >= 7 && px <= 8) return shade(rgb(0x8a5a38), 0.85 + noise(2) * 0.3); // stick
  const dx = px - 7.5;
  const dy = py - 3.5;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 1.6) return rgb(0xfff3b0);
  if (d < 3) return shade(rgb(0xffc84f), 0.92 + noise(3) * 0.2);
  if (d < 4.2 && noise(61) > 0.4) return rgb(0xf08a2e);
  return [0, 0, 0, 0];
};

export const sandstoneTopPainter: TilePainter = (px, py, noise) => {
  const border = px === 0 || py === 0 || px === 15 || py === 15;
  return shade(rgb(border ? 0xcdbc84 : 0xe0d2a0), 0.96 + noise(2) * 0.08);
};

export const sandstoneSidePainter: TilePainter = (_px, py, noise) => {
  if (py < 2) return shade(rgb(0xe8dcb0), 0.96 + noise(2) * 0.08);
  if (py === 12) return rgb(0xbfae7c); // carved band
  return shade(rgb(0xd8c894), 0.94 + noise(3) * 0.1 + (py % 4 === 0 ? -0.05 : 0));
};

export const chestPainter: TilePainter = (px, py, noise) => {
  const border = px < 2 || py < 2 || px > 13 || py > 13 || py === 7;
  return shade(rgb(border ? 0x6b4f2a : 0xa87f49), 0.9 + noise(2) * 0.2);
};

export const furnacePainter: TilePainter = (px, py, noise) => {
  const mouth = px >= 5 && px <= 10 && py >= 8 && py <= 12;
  return shade(rgb(mouth ? 0x2b2b2b : 0x5c5c5c), 0.9 + noise(2) * 0.2);
};

export const doorPainter: TilePainter = (px, py, noise) => {
  const win = px >= 4 && px <= 11 && py >= 2 && py <= 6;
  return shade(rgb(win ? 0x3a2d1c : 0x8a6a3e), 0.9 + noise(2) * 0.2);
};

export const bedPainter: TilePainter = (_px, py, noise) =>
  shade(rgb(py < 5 ? 0xf2f2f2 : 0xc23b3b), 0.92 + noise(2) * 0.16);

export const ladderPainter: TilePainter = (px, py, noise) => {
  const rail = px === 3 || px === 12;
  const rung = py % 4 === 1 && px > 3 && px < 12;
  return rail || rung ? shade(rgb(0xa87f49), 0.9 + noise(2) * 0.2) : [0, 0, 0, 0];
};

export const craftingTablePainter: TilePainter = (px, py, noise) => {
  const grid = px % 5 === 0 || py % 5 === 0;
  return shade(rgb(grid ? 0x6b4f2a : 0xb28a50), 0.9 + noise(2) * 0.2);
};

export const farmlandPainter: TilePainter = (_px, py, noise) =>
  shade(rgb(py % 4 === 2 ? 0x45301e : 0x5c4028), 0.9 + noise(2) * 0.2);

export const wheatPainter: TilePainter = (px, py, noise) => {
  if (py >= 6 && (px === 7 || px === 8)) return shade(rgb(0xb89a3a), 0.9 + noise(2) * 0.2);
  if (py < 7 && Math.abs(px - 7.5) < 3) return shade(rgb(0xd8b84f), 0.9 + noise(3) * 0.2);
  return [0, 0, 0, 0];
};

export const carrotCropPainter: TilePainter = (px, py, noise) => {
  if (py >= 9 && px >= 6 && px <= 9) return shade(rgb(0xe07b2e), 0.9 + noise(2) * 0.2);
  if (py < 10 && Math.abs(px - 7.5) < 4) return shade(rgb(0x4c9140), 0.9 + noise(3) * 0.2);
  return [0, 0, 0, 0];
};

export const potatoCropPainter: TilePainter = (px, py, noise) => {
  if (py >= 10 && px >= 6 && px <= 9) return shade(rgb(0xc8a86a), 0.9 + noise(2) * 0.2);
  if (py < 11 && Math.abs(px - 7.5) < 4) return shade(rgb(0x4c9140), 0.9 + noise(3) * 0.2);
  return [0, 0, 0, 0];
};

export const lavaPainter: TilePainter = (_px, _py, noise) =>
  shade(rgb(noise(9) > 0.7 ? 0xffc84f : 0xf06a1e), 0.9 + noise(2) * 0.25);

export const signPainter: TilePainter = (px, py, noise) => {
  const board = py >= 2 && py <= 9;
  const post = px >= 7 && px <= 8 && py > 9;
  return board || post ? shade(rgb(0xc8a86a), 0.9 + noise(2) * 0.2) : [0, 0, 0, 0];
};
