import { coatBase } from './mob-texture-features';
import { mix, rgb, shade } from './mob-texture-paint';
import type { FaceCanvas, MobFace, PartPainter } from './mob-texture-paint';
import type { MobPartKeyOf } from './mob-textures';

/** Zombie face painters. Front (pz) carries sunken eyes, teeth and scar. */

const ZOMBIE = {
  skin: rgb(0x6fae5a),
  skinDark: rgb(0x4d7d3e),
  shirt: rgb(0x2e7d6b),
  shirtDark: rgb(0x1f5c4f),
  pants: rgb(0x3a4a8c),
  hair: rgb(0x3f6b34),
};

function zombieHead(face: MobFace, c: FaceCanvas): void {
  coatBase(c, ZOMBIE.skin, ZOMBIE.skinDark, 14);
  c.blotches(4, mix(ZOMBIE.skin, rgb(0x8a9a4a), 0.5), 4, 51); // decay patches
  if (face === 'pz') {
    c.rect(4, 8, 8, 3, ZOMBIE.hair); // heavy brows
    c.rect(20, 8, 8, 3, ZOMBIE.hair);
    c.rect(5, 11, 6, 5, rgb(0x14181a)); // sunken eyes
    c.rect(21, 11, 6, 5, rgb(0x14181a));
    c.px(7, 13, rgb(0xd63a2f)); // red glint
    c.px(23, 13, rgb(0xd63a2f));
    c.ellipse(16, 19, 3, 3, ZOMBIE.skinDark); // nose
    c.rect(9, 25, 14, 4, rgb(0x2c2118)); // open mouth
    for (let x = 10; x < 22; x += 4) c.rect(x, 25, 3, 2, rgb(0xe8e0c8)); // teeth
    c.rect(26, 18, 2, 7, mix(ZOMBIE.skin, rgb(0xa03a3a), 0.55)); // scar
  }
  if (face === 'px' || face === 'nx') {
    c.ellipse(16, 15, 4, 5, ZOMBIE.skinDark); // ear
    c.rect(0, 0, 32, 6, ZOMBIE.hair); // hairline
  }
  if (face === 'nz') c.rect(0, 0, 32, 12, ZOMBIE.hair);
  if (face === 'py') c.coat(ZOMBIE.hair);
}

function zombieHair(face: MobFace, c: FaceCanvas): void {
  coatBase(c, ZOMBIE.hair, shade(ZOMBIE.hair, 0.75), 12);
  c.speckles(60, shade(ZOMBIE.hair, 1.25), 52); // strands
  if (face === 'pz' || face === 'px' || face === 'nx') {
    for (let x = 0; x < 32; x += 5) c.rect(x, 24, 3, 8, shade(ZOMBIE.hair, 0.85)); // ragged fringe
  }
}

function zombieTorso(face: MobFace, c: FaceCanvas): void {
  coatBase(c, ZOMBIE.shirt, ZOMBIE.shirtDark, 12);
  c.speckles(36, ZOMBIE.shirtDark, 53); // grime
  if (face === 'pz') {
    c.rect(12, 0, 8, 5, ZOMBIE.skin); // collar opening
    c.ellipse(22, 18, 5, 7, ZOMBIE.skinDark); // torn hole
    c.ellipse(22, 18, 3, 5, rgb(0x5c2e2e));
    c.rect(4, 26, 24, 3, ZOMBIE.shirtDark); // hem
  }
  if (face === 'nz') {
    c.blotches(5, ZOMBIE.shirtDark, 5, 54);
    c.rect(4, 26, 24, 3, ZOMBIE.shirtDark);
  }
  if (face === 'py') c.coat(ZOMBIE.shirtDark);
}

function zombieArm(face: MobFace, c: FaceCanvas): void {
  coatBase(c, ZOMBIE.skin, ZOMBIE.skinDark, 10);
  c.rect(0, 0, 32, 9, ZOMBIE.shirt); // torn sleeve
  for (let x = 0; x < 32; x += 6) c.rect(x, 9, 3, 3, ZOMBIE.shirtDark);
  if (face === 'ny') {
    c.coat(ZOMBIE.skinDark); // hand
    c.rect(6, 0, 3, 32, shade(ZOMBIE.skinDark, 0.7)); // fingers
    c.rect(15, 0, 3, 32, shade(ZOMBIE.skinDark, 0.7));
    c.rect(24, 0, 3, 32, shade(ZOMBIE.skinDark, 0.7));
  }
}

function zombieLeg(face: MobFace, c: FaceCanvas): void {
  coatBase(c, ZOMBIE.pants, shade(ZOMBIE.pants, 0.78), 10);
  c.speckles(30, shade(ZOMBIE.pants, 0.7), 55);
  if (face === 'pz') c.ellipse(16, 16, 6, 5, mix(ZOMBIE.pants, ZOMBIE.skin, 0.35)); // worn knee
  c.rect(0, 27, 32, 5, rgb(0x4a3a2c)); // shoe
  if (face === 'ny') c.coat(rgb(0x33281e));
}

export const ZOMBIE_PAINTERS: Record<MobPartKeyOf<'zombie'>, PartPainter> = {
  'zombie.torso': zombieTorso,
  'zombie.head': zombieHead,
  'zombie.hair': zombieHair,
  'zombie.arm': zombieArm,
  'zombie.leg': zombieLeg,
};
