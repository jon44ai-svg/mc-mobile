import { AIR, BLOCK } from '../../config/blocks';
import { heightAtColumn, type GenContext } from './context';
import { SALT, hash3, saltedSeed } from './hash';

export type StructureType = 'hut' | 'tower' | 'well';

interface Stamp {
  readonly ctx: GenContext;
  readonly cx: number;
  readonly cz: number;
  readonly g: number;
}

const slab = (s: Stamp, y: number, id: number): void => {
  for (let x = s.cx - 2; x <= s.cx + 2; x++) for (let z = s.cz - 2; z <= s.cz + 2; z++) s.ctx.set(x, y, z, id);
};

function perimeter(s: Stamp, y: number, id: number, skip?: (x: number, z: number) => boolean): void {
  for (let x = s.cx - 2; x <= s.cx + 2; x++)
    for (let z = s.cz - 2; z <= s.cz + 2; z++) {
      if (Math.max(Math.abs(x - s.cx), Math.abs(z - s.cz)) !== 2) continue;
      if (skip?.(x, z)) continue;
      s.ctx.set(x, y, z, id);
    }
}

const ruined = (s: Stamp, x: number, y: number, z: number, p: number): boolean =>
  hash3(x, y, z, saltedSeed(s.ctx.seed, SALT.struct)) < p;

const corners = (s: Stamp): readonly (readonly [number, number])[] => [
  [s.cx - 2, s.cz - 2],
  [s.cx + 2, s.cz - 2],
  [s.cx - 2, s.cz + 2],
  [s.cx + 2, s.cz + 2],
];

function stampHut(s: Stamp): void {
  const { ctx, cx, cz, g } = s;
  slab(s, g, BLOCK.planks);
  for (const [x, z] of corners(s)) for (let y = g + 1; y <= g + 3; y++) ctx.set(x, y, z, BLOCK.log);
  for (let y = g + 1; y <= g + 2; y++)
    perimeter(s, y, BLOCK.planks, (x, z) => {
      if (x === cx && z === cz + 2) return true;
      if (y === g + 2 && z === cz && Math.abs(x - cx) === 2) return true;
      if (Math.abs(x - cx) === 2 && Math.abs(z - cz) === 2) return true;
      return ruined(s, x, y, z, 0.15);
    });
  slab(s, g + 4, BLOCK.planks);
  for (let x = cx - 2; x <= cx + 2; x++) ctx.set(x, g + 5, cz, BLOCK.planks);
  ctx.set(cx - 1, g + 1, cz - 1, BLOCK.torch);
  ctx.set(cx + 1, g + 1, cz - 1, BLOCK.ironOre);
  ctx.set(cx + 1, g + 1, cz + 1, BLOCK.cobble);
}

function stampTower(s: Stamp): void {
  const { ctx, cx, cz, g } = s;
  slab(s, g, BLOCK.cobble);
  for (let y = g + 1; y <= g + 6; y++)
    perimeter(s, y, BLOCK.cobble, (x, z) => {
      if (x === cx && z === cz + 2 && y <= g + 2) return true;
      if (y === g + 4 && z === cz && Math.abs(x - cx) === 2) return true;
      return y >= g + 5 && ruined(s, x, y, z, 0.25);
    });
  perimeter(s, g + 7, BLOCK.brick, (x, z) => (x + z) % 2 === 0 || ruined(s, x, g + 7, z, 0.3));
  ctx.set(cx - 1, g + 1, cz - 1, BLOCK.torch);
  ctx.set(cx + 1, g + 1, cz - 1, BLOCK.goldOre);
  ctx.set(cx + 1, g + 1, cz + 1, BLOCK.ironOre);
}

function stampWell(s: Stamp): void {
  const { ctx, cx, cz, g } = s;
  for (let x = cx - 1; x <= cx + 1; x++)
    for (let z = cz - 1; z <= cz + 1; z++) {
      ctx.set(x, g - 1, z, BLOCK.cobble);
      ctx.set(x, g, z, BLOCK.water);
    }
  perimeter(s, g + 1, BLOCK.cobble);
  for (const [x, z] of corners(s)) for (let y = g + 2; y <= g + 3; y++) ctx.set(x, y, z, BLOCK.log);
  slab(s, g + 4, BLOCK.planks);
  ctx.set(cx - 2, g + 2, cz, BLOCK.torch);
}

export function stampStructure(ctx: GenContext, type: StructureType, cx: number, cz: number): void {
  // Ground = highest footprint column, so flattening only fills a skirt
  // and never cuts below terrain height (surface invariant).
  let ground = ctx.waterLevel + 1;
  for (let x = cx - 2; x <= cx + 2; x++)
    for (let z = cz - 2; z <= cz + 2; z++) ground = Math.max(ground, heightAtColumn(ctx, x, z));
  const biome = ctx.biomes[cz * ctx.dims.sx + cx] ?? 'plains';
  const groundBlock =
    biome === 'desert' || biome === 'beach'
      ? BLOCK.sand
      : biome === 'snow'
        ? BLOCK.snow
        : biome === 'swamp'
          ? BLOCK.mud
          : BLOCK.grass;
  for (let x = cx - 2; x <= cx + 2; x++)
    for (let z = cz - 2; z <= cz + 2; z++) {
      for (let y = ground + 1; y <= Math.min(ctx.dims.sy - 1, ground + 10); y++) ctx.set(x, y, z, AIR);
      for (let y = 1; y <= ground; y++) {
        if (y === ground) ctx.set(x, y, z, groundBlock);
        else if (ctx.get(x, y, z) === AIR || ctx.get(x, y, z) === BLOCK.water) {
          ctx.set(x, y, z, y >= ground - 3 ? BLOCK.dirt : BLOCK.stone);
        }
      }
    }
  const s: Stamp = { ctx, cx, cz, g: ground };
  if (type === 'hut') stampHut(s);
  else if (type === 'tower') stampTower(s);
  else stampWell(s);
}
