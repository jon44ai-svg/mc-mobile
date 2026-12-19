import { coatBase } from './mob-texture-features';
import { rgb, shade } from './mob-texture-paint';
import type { FaceCanvas, MobFace, PartPainter } from './mob-texture-paint';
import type { MobPartKeyOf } from './mob-textures';

/** Skeleton face painters. Front (pz) carries eye sockets, teeth and ribs. */

const BONE = {
  bone: rgb(0xe8e8e2),
  boneShade: rgb(0xc4c4ba),
  dark: rgb(0x1c1c20),
  gap: rgb(0x3a3a40),
};

function boneBase(c: FaceCanvas): void {
  coatBase(c, BONE.bone, BONE.boneShade, 10);
  c.speckles(36, BONE.boneShade, 61); // pores
}

function skeletonSkull(face: MobFace, c: FaceCanvas): void {
  boneBase(c);
  if (face === 'pz') {
    c.ellipse(9, 13, 5, 6, BONE.dark); // eye sockets
    c.ellipse(23, 13, 5, 6, BONE.dark);
    c.px(9, 13, rgb(0xd63a2f));
    c.px(23, 13, rgb(0xd63a2f));
    c.ellipse(16, 21, 3, 4, BONE.dark); // nose cavity
    for (let x = 8; x <= 24; x += 4) c.rect(x, 27, 2, 5, BONE.gap); // teeth lines
    c.rect(24, 2, 2, 8, BONE.gap); // crack
    c.rect(25, 8, 4, 2, BONE.gap);
  }
  if (face === 'px' || face === 'nx') {
    c.ellipse(16, 14, 5, 6, BONE.dark); // temple hollow
    c.rect(6, 26, 20, 3, BONE.boneShade); // jaw hinge line
  }
  if (face === 'nz') c.rect(14, 4, 4, 24, BONE.boneShade); // skull seam
  if (face === 'py') c.blotches(6, BONE.boneShade, 4, 62);
}

function skeletonJaw(face: MobFace, c: FaceCanvas): void {
  boneBase(c);
  if (face === 'pz' || face === 'px' || face === 'nx') {
    for (let x = 4; x < 30; x += 5) c.rect(x, 2, 2, 12, BONE.gap); // teeth
    c.rect(0, 16, 32, 3, BONE.boneShade);
  }
  if (face === 'ny') c.coat(BONE.boneShade);
}

function skeletonRibcage(face: MobFace, c: FaceCanvas): void {
  c.coat(BONE.gap); // dark body cavity behind ribs
  c.noise(0.08, 63);
  if (face === 'py' || face === 'ny') {
    boneBase(c);
    return;
  }
  c.rect(14, 0, 4, 32, BONE.bone); // spine/sternum
  for (let i = 0; i < 4; i++) {
    const y = 3 + i * 8;
    c.rect(2, y, 28, 4, BONE.bone); // rib bar
    c.rect(2, y + 3, 28, 1, BONE.boneShade);
    c.ellipse(4, y + 2, 3, 3, BONE.bone); // rib ends curve down
    c.ellipse(28, y + 2, 3, 3, BONE.bone);
  }
  c.speckles(24, BONE.boneShade, 64);
}

function skeletonLimb(face: MobFace, c: FaceCanvas): void {
  boneBase(c);
  c.rect(0, 0, 32, 5, BONE.boneShade); // joint knuckle
  c.rect(0, 14, 32, 4, BONE.gap); // joint gap
  c.rect(13, 5, 6, 9, shade(BONE.bone, 1.02)); // bone shaft highlight
  c.rect(13, 18, 6, 14, shade(BONE.bone, 1.02));
  c.rect(0, 28, 32, 4, BONE.boneShade);
  if (face === 'ny') c.coat(BONE.boneShade);
}

export const SKELETON_PAINTERS: Record<MobPartKeyOf<'skeleton'>, PartPainter> = {
  'skeleton.ribcage': skeletonRibcage,
  'skeleton.skull': skeletonSkull,
  'skeleton.jaw': skeletonJaw,
  'skeleton.arm': skeletonLimb,
  'skeleton.leg': skeletonLimb,
};
