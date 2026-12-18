import { coatBase, eyePair } from './mob-texture-features';
import { mix, rgb, shade } from './mob-texture-paint';
import type { FaceCanvas, MobFace, PartPainter } from './mob-texture-paint';
import type { MobPartKeyOf } from './mob-textures';

/** Sheep face painters. Front (pz) carries eyes, muzzle and wool fringe. */

const SHEEP = {
  wool: rgb(0xf2f0e8),
  woolShade: rgb(0xcfc8b2),
  face: rgb(0x5a4a3f),
  faceDark: rgb(0x40342b),
  hoof: rgb(0x2e2620),
};

/** Chunky wool: shaded curl crescents in offset rows over a pale base. */
function wool(c: FaceCanvas): void {
  coatBase(c, SHEEP.wool, shade(SHEEP.wool, 0.96), 8);
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = col * 7 + (row % 2 === 0 ? 3 : 6) + c.noiseAt(col, row, 21) * 2;
      const cy = row * 7 + 4 + c.noiseAt(row, col, 22) * 2;
      c.ellipse(cx, cy, 3.6, 3.2, SHEEP.woolShade);
      c.ellipse(cx - 0.8, cy - 1, 3, 2.6, shade(SHEEP.wool, 1.03));
    }
  }
  c.speckles(40, SHEEP.woolShade, 23);
  c.noise(0.05, 24);
}

function sheepFace(face: MobFace, c: FaceCanvas): void {
  coatBase(c, SHEEP.face, SHEEP.faceDark, 10);
  if (face === 'pz') {
    for (let x = 0; x < 32; x += 6) c.ellipse(x + 3, 2, 3.4, 3, SHEEP.wool); // fringe
    eyePair(c, 10, 8, 6, 7);
    c.ellipse(16, 23, 7, 5, mix(SHEEP.face, rgb(0x8a7460), 0.55)); // muzzle
    c.ellipse(12, 24, 2, 1.6, SHEEP.faceDark); // nostrils
    c.ellipse(20, 24, 2, 1.6, SHEEP.faceDark);
    c.rect(13, 28, 6, 2, SHEEP.faceDark); // mouth
  }
  if (face === 'px' || face === 'nx') c.ellipse(15, 18, 6, 7, mix(SHEEP.face, SHEEP.faceDark, 0.4));
  if (face === 'py') wool(c);
  if (face === 'ny') c.coat(SHEEP.faceDark);
}

function sheepEar(face: MobFace, c: FaceCanvas): void {
  coatBase(c, SHEEP.face, SHEEP.faceDark, 6);
  if (face === 'pz') {
    c.ellipse(16, 16, 10, 7, mix(SHEEP.face, rgb(0xd98a9c), 0.55)); // inner ear
    c.ellipse(16, 16, 6, 4, rgb(0xd98a9c));
  }
}

function sheepLeg(face: MobFace, c: FaceCanvas): void {
  coatBase(c, SHEEP.face, SHEEP.faceDark, 8);
  woolBand(c);
  c.rect(0, 25, 32, 7, SHEEP.hoof);
  if (face === 'pz') c.rect(15, 26, 2, 6, shade(SHEEP.hoof, 1.6));
  if (face === 'ny') c.coat(SHEEP.hoof);
}

function woolBand(c: FaceCanvas): void {
  c.rect(0, 0, 32, 7, SHEEP.wool);
  for (let x = 0; x < 32; x += 6) c.ellipse(x + 3, 7, 3.4, 2.6, SHEEP.woolShade);
}

const woolPart: PartPainter = (_face, c) => wool(c);

export const SHEEP_PAINTERS: Record<MobPartKeyOf<'sheep'>, PartPainter> = {
  'sheep.wool': woolPart,
  'sheep.woolTop': woolPart,
  'sheep.face': sheepFace,
  'sheep.cap': woolPart,
  'sheep.ear': sheepEar,
  'sheep.leg': sheepLeg,
};
