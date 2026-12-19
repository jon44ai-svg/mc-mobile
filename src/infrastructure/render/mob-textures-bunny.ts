import { coatBase, eyePair } from './mob-texture-features';
import { mix, rgb, shade } from './mob-texture-paint';
import type { FaceCanvas, MobFace, PartPainter } from './mob-texture-paint';
import type { MobPartKeyOf } from './mob-textures';

/** Bunny face painters. Front (pz) carries big eyes, nose and buck teeth. */

const BUNNY = {
  fur: rgb(0xc9b8a3),
  light: rgb(0xe4d6c2),
  dark: rgb(0xa68f73),
  pink: rgb(0xf2a7b8),
  cream: rgb(0xf6f2ea),
};

function bunnyBody(face: MobFace, c: FaceCanvas): void {
  coatBase(c, BUNNY.fur, BUNNY.light, 16);
  c.speckles(70, BUNNY.dark, 31); // guard hairs
  c.speckles(50, BUNNY.light, 32);
  if (face === 'pz') c.ellipse(16, 22, 10, 9, BUNNY.cream); // chest bib
  if (face === 'px' || face === 'nx') c.blotches(3, BUNNY.dark, 5, 33);
  if (face === 'ny') c.coat(BUNNY.cream);
}

function bunnyHead(face: MobFace, c: FaceCanvas): void {
  coatBase(c, mix(BUNNY.fur, BUNNY.light, 0.4), BUNNY.light, 10);
  c.speckles(40, BUNNY.dark, 34);
  if (face === 'pz') {
    eyePair(c, 9, 8, 6, 8); // big eyes
    c.ellipse(16, 22, 8, 6, BUNNY.cream); // muzzle
    c.ellipse(16, 19, 3, 2.2, rgb(0xd95f83)); // nose
    c.rect(15, 21, 2, 3, BUNNY.dark); // mouth split
    c.rect(12, 24, 8, 5, rgb(0xffffff)); // buck teeth
    c.rect(15, 24, 2, 5, shade(BUNNY.cream, 0.8));
    for (const y of [20, 22]) {
      c.speckles(1, BUNNY.dark, y);
      c.px(4, y, BUNNY.dark); // whisker dots
      c.px(27, y, BUNNY.dark);
    }
  }
  if (face === 'px' || face === 'nx') c.ellipse(16, 20, 7, 6, BUNNY.cream);
  if (face === 'py') c.blotches(5, BUNNY.dark, 3, 35);
}

function bunnyEar(face: MobFace, c: FaceCanvas): void {
  coatBase(c, BUNNY.fur, BUNNY.light, 8);
  if (face === 'pz') {
    c.ellipse(16, 16, 8, 13, BUNNY.pink); // inner ear
    c.ellipse(16, 16, 5, 10, mix(BUNNY.pink, BUNNY.cream, 0.4));
    c.rect(0, 0, 32, 3, BUNNY.dark); // dark tip
  }
  if (face === 'nz') {
    c.speckles(50, BUNNY.dark, 36);
    c.rect(0, 0, 32, 3, BUNNY.dark);
  }
}

function bunnyTail(_face: MobFace, c: FaceCanvas): void {
  coatBase(c, BUNNY.cream, shade(BUNNY.cream, 0.92), 10);
  c.blotches(12, shade(BUNNY.cream, 0.88), 3.4, 37); // puff curls
  c.speckles(40, shade(BUNNY.cream, 0.82), 38);
}

function bunnyNose(face: MobFace, c: FaceCanvas): void {
  coatBase(c, rgb(0xe87f9c), BUNNY.pink, 5);
  if (face === 'pz') {
    c.ellipse(10, 16, 2.6, 3.6, rgb(0x9c3a58));
    c.ellipse(22, 16, 2.6, 3.6, rgb(0x9c3a58));
  }
}

function bunnyLeg(face: MobFace, c: FaceCanvas): void {
  coatBase(c, mix(BUNNY.fur, BUNNY.dark, 0.3), BUNNY.light, 8);
  c.speckles(40, BUNNY.dark, 39);
  c.rect(0, 26, 32, 6, BUNNY.cream); // paw
  if (face === 'pz') {
    c.rect(10, 26, 2, 6, shade(BUNNY.cream, 0.78)); // toe lines
    c.rect(20, 26, 2, 6, shade(BUNNY.cream, 0.78));
  }
}

export const BUNNY_PAINTERS: Record<MobPartKeyOf<'bunny'>, PartPainter> = {
  'bunny.body': bunnyBody,
  'bunny.head': bunnyHead,
  'bunny.ear': bunnyEar,
  'bunny.tail': bunnyTail,
  'bunny.nose': bunnyNose,
  'bunny.leg': bunnyLeg,
};
