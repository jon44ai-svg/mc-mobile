import { coatBase, eyePair } from './mob-texture-features';
import { mix, rgb, shade } from './mob-texture-paint';
import type { FaceCanvas, MobFace, PartPainter } from './mob-texture-paint';
import type { MobPartKeyOf } from './mob-textures';

/** Pig face painters. Front (pz) carries eyes, snout and nostrils. */

const PIG = {
  skin: rgb(0xf2a7b8),
  light: rgb(0xf9c9d4),
  dark: rgb(0xe87f9c),
  deep: rgb(0xc94f74),
  hoof: rgb(0x8a4a5e),
};

function pigBody(face: MobFace, c: FaceCanvas): void {
  coatBase(c, PIG.skin, PIG.light, 16);
  if (face === 'px' || face === 'nx') {
    c.blotches(4, mix(PIG.skin, PIG.dark, 0.55), 5, 9); // flank spots
    c.rect(0, 27, 32, 5, mix(PIG.skin, PIG.dark, 0.35)); // belly shade
  }
  if (face === 'py') c.rect(13, 0, 6, 32, mix(PIG.skin, PIG.dark, 0.4)); // spine
  if (face === 'ny') c.coat(mix(PIG.skin, PIG.light, 0.5));
  c.noise(0.05, 11);
}

function pigHead(face: MobFace, c: FaceCanvas): void {
  coatBase(c, mix(PIG.skin, PIG.light, 0.35), PIG.light, 10);
  if (face === 'pz') {
    eyePair(c, 9, 8, 5, 7);
    c.rect(5, 7, 6, 2, PIG.dark); // brows
    c.rect(21, 7, 6, 2, PIG.dark);
    c.ellipse(5, 20, 4, 3, mix(PIG.skin, PIG.deep, 0.45)); // blush cheeks
    c.ellipse(27, 20, 4, 3, mix(PIG.skin, PIG.deep, 0.45));
    c.rect(13, 24, 6, 2, PIG.dark); // mouth hint under snout line
  }
  if (face === 'px' || face === 'nx') {
    c.ellipse(16, 19, 7, 6, mix(PIG.skin, PIG.dark, 0.3)); // cheek
    c.rect(0, 0, 32, 4, mix(PIG.skin, PIG.dark, 0.35)); // ear shadow
  }
  if (face === 'py') c.blotches(6, PIG.dark, 3, 12); // crown patch
  if (face === 'ny') c.coat(mix(PIG.skin, PIG.dark, 0.3));
}

function pigSnout(face: MobFace, c: FaceCanvas): void {
  coatBase(c, PIG.dark, mix(PIG.dark, PIG.light, 0.4), 6);
  if (face === 'pz') {
    c.rect(0, 0, 32, 3, shade(PIG.dark, 1.12));
    c.rect(0, 29, 32, 3, PIG.deep);
    c.ellipse(10, 16, 3.4, 5, rgb(0x7e2c47)); // nostrils
    c.ellipse(22, 16, 3.4, 5, rgb(0x7e2c47));
    c.px(9, 13, PIG.light);
    c.px(21, 13, PIG.light);
    c.rect(15, 8, 2, 16, mix(PIG.dark, PIG.deep, 0.5)); // centre crease
  }
  if (face === 'ny') c.coat(PIG.deep);
}

function pigEar(face: MobFace, c: FaceCanvas): void {
  coatBase(c, PIG.dark, PIG.skin, 6);
  if (face === 'pz') {
    c.ellipse(16, 17, 9, 11, PIG.deep); // inner ear
    c.ellipse(16, 18, 6, 8, mix(PIG.deep, PIG.light, 0.35));
    c.rect(0, 0, 32, 4, PIG.skin); // folded tip
  }
  if (face === 'nz') c.blotches(5, PIG.deep, 4, 13);
}

function pigTail(face: MobFace, c: FaceCanvas): void {
  coatBase(c, PIG.dark, PIG.skin, 5);
  if (face === 'pz' || face === 'nz') {
    for (let i = 0; i < 26; i++) {
      const a = i * 0.55; // curl spiral
      const r = 2 + i * 0.42;
      const tx = Math.round(16 + Math.cos(a) * r);
      const ty = Math.round(16 + Math.sin(a) * r);
      c.rect(tx, ty, 2, 2, PIG.deep);
    }
  }
}

function pigLeg(face: MobFace, c: FaceCanvas): void {
  coatBase(c, mix(PIG.skin, PIG.dark, 0.25), PIG.light, 8);
  c.rect(0, 24, 32, 8, PIG.hoof);
  c.rect(0, 24, 32, 2, shade(PIG.hoof, 1.25));
  if (face === 'pz') c.rect(15, 25, 2, 7, shade(PIG.hoof, 0.7)); // cloven split
  if (face === 'ny') c.coat(shade(PIG.hoof, 0.75));
}

export const PIG_PAINTERS: Record<MobPartKeyOf<'pig'>, PartPainter> = {
  'pig.body': pigBody,
  'pig.head': pigHead,
  'pig.snout': pigSnout,
  'pig.ear': pigEar,
  'pig.tail': pigTail,
  'pig.leg': pigLeg,
};
