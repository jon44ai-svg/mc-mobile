import * as THREE from 'three/webgpu';

// Sky colour keyframes by sun elevation + deterministic layout helpers.

export interface SkyPalette {
  readonly zenith: THREE.Color;
  readonly horizon: THREE.Color;
  readonly fog: THREE.Color;
  readonly sun: THREE.Color;
  readonly cloud: THREE.Color;
  readonly ground: THREE.Color;
}

export const makePalette = (
  zenith: number,
  horizon: number,
  fog: number,
  sun: number,
  cloud: number,
  ground: number,
): SkyPalette => ({
  zenith: new THREE.Color(zenith),
  horizon: new THREE.Color(horizon),
  fog: new THREE.Color(fog),
  sun: new THREE.Color(sun),
  cloud: new THREE.Color(cloud),
  ground: new THREE.Color(ground),
});

// Keyframes by sun elevation: night, twilight, morning, day.
const STOPS: readonly { readonly elevation: number; readonly palette: SkyPalette }[] = [
  { elevation: -1, palette: makePalette(0x050914, 0x0d1626, 0x0d1626, 0xffd9a0, 0x2a3448, 0x14251a) },
  { elevation: -0.12, palette: makePalette(0x1c2f57, 0xd97b4a, 0x8a6a72, 0xffb36b, 0x9a7f8c, 0x24382a) },
  { elevation: 0.12, palette: makePalette(0x4a90d9, 0xcfe4f2, 0xbdd8ea, 0xffe9b0, 0xf2e8e4, 0x3d5c3a) },
  { elevation: 0.65, palette: makePalette(0x3a7bd5, 0xa8d4f0, 0x8fc4e8, 0xfff3c4, 0xffffff, 0x4a7048) },
];

export function sampleSkyPalette(elevation: number, out: SkyPalette): void {
  const first = STOPS[0];
  const last = STOPS[STOPS.length - 1];
  if (!first || !last) return;
  if (elevation <= first.elevation) return copyPalette(first.palette, out);
  if (elevation >= last.elevation) return copyPalette(last.palette, out);
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1];
    const b = STOPS[i];
    if (!a || !b || elevation > b.elevation) continue;
    const f = (elevation - a.elevation) / (b.elevation - a.elevation);
    out.zenith.lerpColors(a.palette.zenith, b.palette.zenith, f);
    out.horizon.lerpColors(a.palette.horizon, b.palette.horizon, f);
    out.fog.lerpColors(a.palette.fog, b.palette.fog, f);
    out.sun.lerpColors(a.palette.sun, b.palette.sun, f);
    out.cloud.lerpColors(a.palette.cloud, b.palette.cloud, f);
    out.ground.lerpColors(a.palette.ground, b.palette.ground, f);
    return;
  }
}

function copyPalette(from: SkyPalette, out: SkyPalette): void {
  out.zenith.copy(from.zenith);
  out.horizon.copy(from.horizon);
  out.fog.copy(from.fog);
  out.sun.copy(from.sun);
  out.cloud.copy(from.cloud);
  out.ground.copy(from.ground);
}

/** Deterministic RNG so star/cloud layout is stable across sessions. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface CloudPuff {
  x: number;
  y: number;
  z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

export const CLOUD_SPREAD = 170;

/** Deterministic cloud puff layout (seeded, stable across sessions). */
export function generateCloudPuffs(cloudCount: number, rng: () => number): CloudPuff[] {
  const puffs: CloudPuff[] = [];
  const puffTarget = cloudCount * 3;
  for (let c = 0; c < cloudCount; c++) {
    const cx = (rng() - 0.5) * CLOUD_SPREAD;
    const cz = (rng() - 0.5) * CLOUD_SPREAD;
    const cy = 52 + rng() * 10;
    const count = 2 + Math.floor(rng() * 3);
    for (let p = 0; p < count && puffs.length < puffTarget; p++) {
      puffs.push({
        x: cx + (rng() - 0.5) * 10,
        y: cy + (rng() - 0.5) * 1.2,
        z: cz + (rng() - 0.5) * 6,
        sx: 6 + rng() * 10,
        sy: 1.1 + rng() * 0.7,
        sz: 4 + rng() * 6,
      });
    }
  }
  return puffs;
}
