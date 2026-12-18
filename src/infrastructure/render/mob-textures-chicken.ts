import { coatBase, eyePair } from './mob-texture-features';
import { mix, rgb, shade } from './mob-texture-paint';
import type { FaceCanvas, MobFace, PartPainter } from './mob-texture-paint';
import type { MobPartKeyOf } from './mob-textures';

/** Chicken face painters. Front (pz) carries eyes, beak and wattle. */

const CHICKEN = {
  feather: rgb(0xf6f2ea),
  shade: rgb(0xd9d0ba),
  tan: rgb(0xe3d3ae),
  beak: rgb(0xf2992e),
  comb: rgb(0xd63a2f),
};

/** Scalloped feather rows: overlapping arcs, darker rim each row. */
function feathers(c: FaceCanvas, base = CHICKEN.feather): void {
  coatBase(c, base, shade(base, 0.97), 6);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 4; col++) {
      const cx = col * 9 + (row % 2 === 0 ? 4 : 8);
      const cy = row * 7 + 5;
      c.ellipse(cx, cy, 5, 4.4, shade(CHICKEN.shade, 0.92));
      c.ellipse(cx, cy - 1.2, 4.6, 4, shade(base, 1.02));
    }
  }
  c.speckles(30, CHICKEN.tan, 41);
  c.noise(0.04, 42);
}

function chickenBody(face: MobFace, c: FaceCanvas): void {
  feathers(c);
  if (face === 'pz') c.ellipse(16, 18, 10, 11, shade(CHICKEN.feather, 1.03)); // breast
  if (face === 'ny') c.coat(CHICKEN.shade);
}

function chickenHead(face: MobFace, c: FaceCanvas): void {
  coatBase(c, rgb(0xffffff), CHICKEN.feather, 6);
  c.speckles(24, CHICKEN.shade, 43);
  if (face === 'pz') {
    c.rect(4, 9, 7, 8, rgb(0x2a2a30)); // eye outlines (white head)
    c.rect(21, 9, 7, 8, rgb(0x2a2a30));
    eyePair(c, 10, 8, 5, 6);
    c.rect(4, 8, 7, 2, CHICKEN.comb); // brow wattles hint
    c.rect(21, 8, 7, 2, CHICKEN.comb);
    c.ellipse(16, 27, 5, 4, CHICKEN.comb); // chin wattle root
  }
  if (face === 'px' || face === 'nx') {
    c.ellipse(16, 22, 5, 6, CHICKEN.comb); // cheek wattle
    c.ellipse(16, 21, 3, 4, shade(CHICKEN.comb, 1.15));
  }
  if (face === 'py') c.rect(12, 0, 8, 32, CHICKEN.comb); // comb base
}

function chickenBeak(face: MobFace, c: FaceCanvas): void {
  coatBase(c, CHICKEN.beak, shade(CHICKEN.beak, 1.12), 5);
  c.rect(0, 15, 32, 3, shade(CHICKEN.beak, 0.72)); // upper/lower split
  if (face === 'pz') {
    c.ellipse(10, 9, 2.2, 3, shade(CHICKEN.beak, 0.62)); // nostrils
    c.ellipse(22, 9, 2.2, 3, shade(CHICKEN.beak, 0.62));
    c.rect(0, 26, 32, 6, shade(CHICKEN.beak, 0.85)); // lower beak
  }
  if (face === 'py') c.rect(14, 0, 4, 32, shade(CHICKEN.beak, 1.15)); // ridge
}

function chickenComb(face: MobFace, c: FaceCanvas): void {
  coatBase(c, CHICKEN.comb, shade(CHICKEN.comb, 1.18), 6);
  if (face === 'px' || face === 'nx') {
    for (let i = 0; i < 3; i++) c.ellipse(6 + i * 10, 8, 5, 7, shade(CHICKEN.comb, 1.12)); // lobes
    c.rect(0, 24, 32, 8, shade(CHICKEN.comb, 0.82));
  }
  if (face === 'pz' || face === 'nz') c.ellipse(16, 10, 7, 9, shade(CHICKEN.comb, 1.12));
}

function chickenWattle(_face: MobFace, c: FaceCanvas): void {
  coatBase(c, CHICKEN.comb, shade(CHICKEN.comb, 1.15), 6);
  c.ellipse(16, 20, 9, 11, shade(CHICKEN.comb, 0.92));
  c.ellipse(12, 14, 3, 5, shade(CHICKEN.comb, 1.22)); // highlight
}

function chickenWing(face: MobFace, c: FaceCanvas): void {
  feathers(c, mix(CHICKEN.feather, CHICKEN.tan, 0.45));
  if (face === 'px' || face === 'nx') {
    for (let i = 0; i < 4; i++) c.rect(0, 18 + i * 4, 32, 2, CHICKEN.shade); // flight feathers
  }
}

function chickenTail(face: MobFace, c: FaceCanvas): void {
  feathers(c, mix(CHICKEN.feather, CHICKEN.tan, 0.3));
  if (face === 'nz' || face === 'py') {
    for (let x = 4; x < 32; x += 7) c.rect(x, 0, 3, 32, CHICKEN.shade); // tail feather shafts
  }
}

function chickenLeg(face: MobFace, c: FaceCanvas): void {
  coatBase(c, CHICKEN.beak, shade(CHICKEN.beak, 1.1), 4);
  for (let y = 4; y < 32; y += 6) c.rect(0, y, 32, 2, shade(CHICKEN.beak, 0.75)); // scale rings
  if (face === 'ny') c.coat(shade(CHICKEN.beak, 0.7));
}

export const CHICKEN_PAINTERS: Record<MobPartKeyOf<'chicken'>, PartPainter> = {
  'chicken.body': chickenBody,
  'chicken.head': chickenHead,
  'chicken.beak': chickenBeak,
  'chicken.comb': chickenComb,
  'chicken.wattle': chickenWattle,
  'chicken.wing': chickenWing,
  'chicken.tail': chickenTail,
  'chicken.leg': chickenLeg,
};
