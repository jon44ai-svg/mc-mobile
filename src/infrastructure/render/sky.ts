import * as THREE from 'three/webgpu';

/**
 * Sky rig: gradient dome (vertex colours), square sun/moon, stars,
 * blocky drifting clouds, fog colour management and a ground skirt
 * that hides the world edge. All materials are MeshBasicNodeMaterial
 * (one TSL path, both backends) with fog disabled except the skirt.
 *
 * Time convention matches domain/clock.ts: timeOfDay in [0,1),
 * sun elevation = sin((t-0.25)*2pi) (so t=0.5 is solar noon).
 */

export interface SkyOptions {
  /** Dome radius; keep inside camera far. Default 220. */
  readonly radius?: number;
  readonly fogNear?: number;
  readonly fogFar?: number;
  /** When true (default) and a scene is passed, own scene.fog colour. */
  readonly manageFog?: boolean;
  readonly cloudCount?: number;
}

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface Palette {
  readonly zenith: THREE.Color;
  readonly horizon: THREE.Color;
  readonly fog: THREE.Color;
  readonly sun: THREE.Color;
  readonly cloud: THREE.Color;
  readonly ground: THREE.Color;
}

const palette = (
  zenith: number,
  horizon: number,
  fog: number,
  sun: number,
  cloud: number,
  ground: number,
): Palette => ({
  zenith: new THREE.Color(zenith),
  horizon: new THREE.Color(horizon),
  fog: new THREE.Color(fog),
  sun: new THREE.Color(sun),
  cloud: new THREE.Color(cloud),
  ground: new THREE.Color(ground),
});

// Keyframes by sun elevation: night, twilight, morning, day.
const STOPS: readonly { readonly e: number; readonly p: Palette }[] = [
  { e: -1, p: palette(0x050914, 0x0d1626, 0x0d1626, 0xffd9a0, 0x2a3448, 0x14251a) },
  { e: -0.12, p: palette(0x1c2f57, 0xd97b4a, 0x8a6a72, 0xffb36b, 0x9a7f8c, 0x24382a) },
  { e: 0.12, p: palette(0x4a90d9, 0xcfe4f2, 0xbdd8ea, 0xffe9b0, 0xf2e8e4, 0x3d5c3a) },
  { e: 0.65, p: palette(0x3a7bd5, 0xa8d4f0, 0x8fc4e8, 0xfff3c4, 0xffffff, 0x4a7048) },
];

function samplePalette(elevation: number, out: Palette): void {
  const first = STOPS[0];
  const last = STOPS[STOPS.length - 1];
  if (!first || !last) return;
  if (elevation <= first.e) return copyPalette(first.p, out);
  if (elevation >= last.e) return copyPalette(last.p, out);
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1];
    const b = STOPS[i];
    if (!a || !b || elevation > b.e) continue;
    const f = (elevation - a.e) / (b.e - a.e);
    out.zenith.lerpColors(a.p.zenith, b.p.zenith, f);
    out.horizon.lerpColors(a.p.horizon, b.p.horizon, f);
    out.fog.lerpColors(a.p.fog, b.p.fog, f);
    out.sun.lerpColors(a.p.sun, b.p.sun, f);
    out.cloud.lerpColors(a.p.cloud, b.p.cloud, f);
    out.ground.lerpColors(a.p.ground, b.p.ground, f);
    return;
  }
}

function copyPalette(from: Palette, out: Palette): void {
  out.zenith.copy(from.zenith);
  out.horizon.copy(from.horizon);
  out.fog.copy(from.fog);
  out.sun.copy(from.sun);
  out.cloud.copy(from.cloud);
  out.ground.copy(from.ground);
}

/** Deterministic RNG so star/cloud layout is stable across sessions. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CloudPuff {
  x: number;
  y: number;
  z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

export class Sky {
  readonly group: THREE.Group;
  /** Current fog colour (also written into scene.fog when managed). */
  readonly fogColor = new THREE.Color(0x8fc4e8);
  /** Daylight factor in [0.14, 1], same curve as WorldClock.daylight. */
  daylight = 1;

  readonly #radius: number;
  readonly #scene: THREE.Scene | null;
  readonly #manageFog: boolean;
  readonly #dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #sun: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #moon: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #stars: THREE.Points<THREE.BufferGeometry, THREE.PointsNodeMaterial>;
  readonly #clouds: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #puffs: CloudPuff[] = [];
  readonly #skirt: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicNodeMaterial>;
  readonly #current: Palette = palette(0, 0, 0, 0, 0, 0);
  readonly #tmpColor = new THREE.Color();
  readonly #tmpMatrix = new THREE.Matrix4();
  readonly #tmpPos = new THREE.Vector3();
  readonly #tmpQuat = new THREE.Quaternion();
  readonly #tmpScale = new THREE.Vector3();
  #disposed = false;
  #prevFog: THREE.Scene['fog'] = null;
  // -Infinity, not NaN: `Math.abs(elevation - NaN) > eps` is always false,
  // which would leave the dome vertex colours at their zero (black) init.
  #lastElevation = Number.NEGATIVE_INFINITY;

  constructor(scene?: THREE.Scene, options: SkyOptions = {}) {
    this.#radius = options.radius ?? 220;
    this.#scene = scene ?? null;
    this.#manageFog = options.manageFog !== false;
    this.group = new THREE.Group();
    this.group.name = 'sky';

    // Gradient dome via vertex colours (recomputed when time changes).
    const domeGeo = new THREE.SphereGeometry(this.#radius, 24, 14);
    const vertCount = domeGeo.getAttribute('position').count;
    domeGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
    this.#dome = new THREE.Mesh(
      domeGeo,
      new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }),
    );
    this.#dome.renderOrder = -10;
    this.#dome.frustumCulled = false;
    this.group.add(this.#dome);

    // Square sun/moon (blocky, like the world).
    const disc = (size: number, color: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial> => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size),
        new THREE.MeshBasicNodeMaterial({ color, fog: false, depthWrite: false, transparent: true }),
      );
      mesh.renderOrder = -9;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.#sun = disc(this.#radius * 0.16, 0xfff3c4);
    this.#moon = disc(this.#radius * 0.1, 0xe8ecf4);

    // Stars on the upper dome.
    const rng = mulberry32(1337);
    const starCount = 700;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = rng() * Math.PI * 2;
      const y = rng() * 0.95 + 0.03;
      const r = Math.sqrt(1 - y * y) * this.#radius * 0.98;
      starPos[i * 3] = Math.cos(theta) * r;
      starPos[i * 3 + 1] = y * this.#radius * 0.98;
      starPos[i * 3 + 2] = Math.sin(theta) * r;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.#stars = new THREE.Points(
      starGeo,
      new THREE.PointsNodeMaterial({
        color: 0xffffff,
        size: 2,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      }),
    );
    this.#stars.renderOrder = -8;
    this.#stars.frustumCulled = false;
    this.group.add(this.#stars);

    // Blocky clouds: one InstancedMesh of flattened boxes.
    const cloudCount = Number.isFinite(options.cloudCount) ? Math.max(0, Math.floor(options.cloudCount as number)) : 42;
    const puffTarget = cloudCount * 3;
    this.#clouds = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicNodeMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.72,
        fog: false,
        depthWrite: false,
      }),
      puffTarget,
    );
    this.#clouds.renderOrder = -7;
    this.#clouds.frustumCulled = false;
    const spread = 170;
    for (let c = 0; c < cloudCount; c++) {
      const cx = (rng() - 0.5) * spread;
      const cz = (rng() - 0.5) * spread;
      const cy = 52 + rng() * 10;
      const puffs = 2 + Math.floor(rng() * 3);
      for (let p = 0; p < puffs && this.#puffs.length < puffTarget; p++) {
        this.#puffs.push({
          x: cx + (rng() - 0.5) * 10,
          y: cy + (rng() - 0.5) * 1.2,
          z: cz + (rng() - 0.5) * 6,
          sx: 6 + rng() * 10,
          sy: 1.1 + rng() * 0.7,
          sz: 4 + rng() * 6,
        });
      }
    }
    this.#clouds.count = this.#puffs.length;
    this.group.add(this.#clouds);

    // Ground skirt: extends the world to the horizon under the fog.
    this.#skirt = new THREE.Mesh(
      new THREE.CircleGeometry(this.#radius, 40),
      new THREE.MeshBasicNodeMaterial({ color: 0x4a7048 }),
    );
    this.#skirt.rotation.x = -Math.PI / 2;
    this.#skirt.position.y = -0.05;
    this.#skirt.renderOrder = -6;
    this.group.add(this.#skirt);

    if (scene) {
      scene.add(this.group);
      if (this.#manageFog) {
        this.#prevFog = scene.fog;
        scene.fog = new THREE.Fog(this.fogColor.getHex(), options.fogNear ?? 30, options.fogFar ?? 95);
      }
    }
    this.update(0.32, { x: 0, y: 20, z: 0 });
  }

  /**
   * Advance the sky. `dtSeconds` (optional) drifts clouds; omitting it
   * keeps clouds static (deterministic screenshots).
   */
  update(timeOfDay: number, cameraPos: Vec3Like, dtSeconds = 0): void {
    if (this.#disposed || !Number.isFinite(timeOfDay)) return;
    const t = ((timeOfDay % 1) + 1) % 1;
    const elevation = Math.sin((t - 0.25) * Math.PI * 2);
    this.daylight = 0.14 + 0.86 * Math.max(0, Math.min(1, (elevation + 0.25) / 0.9));
    samplePalette(elevation, this.#current);
    const pal = this.#current;

    this.fogColor.copy(pal.fog);
    if (this.#manageFog && this.#scene?.fog instanceof THREE.Fog) {
      this.#scene.fog.color.copy(pal.fog);
    }

    // Dome gradient: horizon -> zenith (skip when elevation unchanged).
    if (Math.abs(elevation - this.#lastElevation) > 0.0005) {
      this.#lastElevation = elevation;
      const pos = this.#dome.geometry.getAttribute('position');
      const col = this.#dome.geometry.getAttribute('color');
      for (let i = 0; i < pos.count; i++) {
        const h = Math.max(0, Math.min(1, (pos.getY(i) / this.#radius) * 1.6 + 0.12));
        this.#tmpColor.lerpColors(pal.horizon, pal.zenith, Math.pow(h, 0.75));
        col.setXYZ(i, this.#tmpColor.r, this.#tmpColor.g, this.#tmpColor.b);
      }
      col.needsUpdate = true;
    }

    // Sun/moon ride opposite ends of the same arc (east -> west).
    const angle = (t - 0.25) * Math.PI * 2;
    const sunDir = this.#tmpPos.set(Math.cos(angle), Math.sin(angle), 0.35).normalize();
    const dist = this.#radius * 0.92;
    this.#sun.position.copy(sunDir).multiplyScalar(dist);
    this.#sun.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sunDir.clone().negate());
    this.#sun.material.color.copy(pal.sun);
    this.#sun.material.opacity = Math.max(0, Math.min(1, (elevation + 0.18) / 0.25));
    this.#moon.position.copy(sunDir).multiplyScalar(-dist);
    this.#moon.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sunDir);
    this.#moon.material.opacity = Math.max(0, Math.min(1, (-elevation + 0.05) / 0.3)) * 0.95;

    this.#stars.material.opacity = Math.max(0, Math.min(1, (-elevation - 0.02) / 0.35));
    this.#stars.visible = this.#stars.material.opacity > 0;
    this.#sun.visible = this.#sun.material.opacity > 0;
    this.#moon.visible = this.#moon.material.opacity > 0;

    // Clouds drift +x and wrap around the camera.
    this.#clouds.material.color.copy(pal.cloud);
    this.#clouds.material.opacity = 0.25 + 0.5 * this.daylight;
    const spread = 170;
    for (let i = 0; i < this.#puffs.length; i++) {
      const puff = this.#puffs[i];
      if (!puff) continue;
      if (dtSeconds > 0) {
        puff.x += dtSeconds * 1.1;
        if (puff.x > spread / 2) puff.x -= spread;
      }
      this.#tmpMatrix.compose(
        this.#tmpPos.set(puff.x, puff.y, puff.z),
        this.#tmpQuat.identity(),
        this.#tmpScale.set(puff.sx, puff.sy, puff.sz),
      );
      this.#clouds.setMatrixAt(i, this.#tmpMatrix);
    }
    this.#clouds.instanceMatrix.needsUpdate = true;

    this.#skirt.material.color.copy(pal.ground);

    // Rig follows the camera (clouds/skirt stay world-anchored in x/z
    // via the group offset; their local coords are camera-relative).
    this.group.position.set(cameraPos.x, 0, cameraPos.z);
    this.#dome.position.y = cameraPos.y;
    this.#sun.position.y += cameraPos.y;
    this.#moon.position.y += cameraPos.y;
    this.#stars.position.y = cameraPos.y;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.group.removeFromParent();
    this.#clouds.dispose();
    if (this.#manageFog && this.#scene) this.#scene.fog = this.#prevFog;
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        const material = obj.material as THREE.Material | THREE.Material[];
        if (Array.isArray(material)) for (const m of material) m.dispose();
        else material.dispose();
      }
    });
  }
}
