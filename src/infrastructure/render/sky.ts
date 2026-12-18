import * as THREE from 'three/webgpu';

import { DAY_START_TIME } from '../../config/config';
import { SWIM } from '../../config/swim';
import { CLOUD_SPREAD, generateCloudPuffs, makePalette, mulberry32, sampleSkyPalette } from './sky-palette';
import type { CloudPuff, SkyPalette } from './sky-palette';
import { buildSkyClouds, buildSkyDisc, buildSkyDome, buildSkySkirt, buildSkyStars } from './sky-rig';
import type { SkyClouds, SkyDisc, SkyDome, SkySkirt, SkyStars } from './sky-rig';

/**
 * Sky rig: gradient dome, square sun/moon, stars, blocky clouds, fog
 * colour, ground skirt. Time convention matches domain/clock.ts:
 * timeOfDay in [0,1), sun elevation = sin((t-0.25)*2pi), t=0.5 noon.
 * Owns GPU resources; dispose() releases them and restores scene fog.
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

const DEFAULT_RADIUS = 220;
const DEFAULT_CLOUD_COUNT = 42;
const LAYOUT_SEED = 1337;
const INITIAL_TIME_OF_DAY = DAY_START_TIME;

const positiveOr = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;

export class Sky {
  readonly group: THREE.Group;
  /** Current fog colour (also written into scene.fog when managed). */
  readonly fogColor = new THREE.Color(0x8fc4e8);

  readonly #radius: number;
  readonly #scene: THREE.Scene | null;
  readonly #manageFog: boolean;
  readonly #dome: SkyDome;
  readonly #sun: SkyDisc;
  readonly #moon: SkyDisc;
  readonly #stars: SkyStars;
  readonly #clouds: SkyClouds;
  readonly #puffs: CloudPuff[];
  readonly #skirt: SkySkirt;
  readonly #currentPalette: SkyPalette = makePalette(0, 0, 0, 0, 0, 0);
  readonly #tmpColor = new THREE.Color();
  readonly #tmpMatrix = new THREE.Matrix4();
  readonly #tmpPosition = new THREE.Vector3();
  readonly #tmpQuaternion = new THREE.Quaternion();
  readonly #tmpScale = new THREE.Vector3();
  readonly #tmpDirection = new THREE.Vector3();
  readonly #forwardAxis = new THREE.Vector3(0, 0, 1);
  #daylight = 1;
  #disposed = false;
  #underwaterFactor = 0;
  readonly #fogNear: number;
  readonly #fogFar: number;
  #previousFog: THREE.Scene['fog'] = null;
  #installedFog: THREE.Fog | null = null;
  // -Infinity, not NaN: dome colours must fill on first update.
  #lastElevation = Number.NEGATIVE_INFINITY;

  constructor(scene?: THREE.Scene, options: SkyOptions = {}) {
    this.#radius = positiveOr(options.radius, DEFAULT_RADIUS);
    this.#fogNear = positiveOr(options.fogNear, 30);
    this.#fogFar = positiveOr(options.fogFar, 95);
    this.#scene = scene ?? null;
    this.#manageFog = options.manageFog !== false;
    this.group = new THREE.Group();
    this.group.name = 'sky';

    const rng = mulberry32(LAYOUT_SEED);
    this.#dome = buildSkyDome(this.#radius);
    this.#sun = buildSkyDisc(this.#radius * 0.16, 0xfff3c4);
    this.#moon = buildSkyDisc(this.#radius * 0.1, 0xe8ecf4);
    this.#stars = buildSkyStars(this.#radius, rng);
    const cloudCount =
      options.cloudCount !== undefined && Number.isFinite(options.cloudCount)
        ? Math.max(0, Math.floor(options.cloudCount))
        : DEFAULT_CLOUD_COUNT;
    this.#puffs = generateCloudPuffs(cloudCount, rng);
    this.#clouds = buildSkyClouds(this.#puffs);
    this.#skirt = buildSkySkirt(this.#radius);
    this.group.add(this.#dome, this.#sun, this.#moon, this.#stars, this.#clouds, this.#skirt);

    if (scene) {
      scene.add(this.group);
      if (this.#manageFog) {
        this.#previousFog = scene.fog;
        this.#installedFog = new THREE.Fog(this.fogColor.getHex(), this.#fogNear, this.#fogFar);
        scene.fog = this.#installedFog;
      }
    }
    this.update(INITIAL_TIME_OF_DAY, { x: 0, y: 20, z: 0 });
  }

  /** Daylight factor in [0.14, 1], same curve as WorldClock.daylight. */
  get daylight(): number {
    return this.#daylight;
  }

  /** 0 = air, 1 = fully submerged: fog lerps to the swim constants. */
  setUnderwaterFactor(factor: number): void {
    this.#underwaterFactor = Number.isFinite(factor) ? Math.max(0, Math.min(1, factor)) : 0;
  }

  /** Advance the sky; dtSeconds (optional) drifts clouds. */
  update(timeOfDay: number, cameraPosition: Vec3Like, dtSeconds = 0): void {
    if (this.#disposed || !Number.isFinite(timeOfDay)) return;
    const t = ((timeOfDay % 1) + 1) % 1;
    const elevation = Math.sin((t - 0.25) * Math.PI * 2);
    this.#daylight = 0.14 + 0.86 * Math.max(0, Math.min(1, (elevation + 0.25) / 0.9));
    sampleSkyPalette(elevation, this.#currentPalette);
    const palette = this.#currentPalette;

    this.fogColor.copy(palette.fog);
    if (this.#underwaterFactor > 0) {
      this.fogColor.lerp(this.#tmpColor.setHex(SWIM.underwaterFogColor), this.#underwaterFactor);
    }
    if (this.#manageFog && this.#scene?.fog instanceof THREE.Fog) {
      const fog = this.#scene.fog;
      fog.color.copy(this.fogColor);
      fog.near = this.#fogNear + (SWIM.underwaterFogNearBlocks - this.#fogNear) * this.#underwaterFactor;
      fog.far = this.#fogFar + (SWIM.underwaterFogFarBlocks - this.#fogFar) * this.#underwaterFactor;
    }
    this.#updateDomeGradient(elevation, palette);
    this.#updateSunMoon(t, elevation, palette);
    this.#updateClouds(palette, dtSeconds);
    this.#skirt.material.color.copy(palette.ground);

    // Rig follows the camera in x/z; dome/sun/moon/stars also in y.
    this.group.position.set(cameraPosition.x, 0, cameraPosition.z);
    this.#dome.position.y = cameraPosition.y;
    this.#sun.position.y += cameraPosition.y;
    this.#moon.position.y += cameraPosition.y;
    this.#stars.position.y = cameraPosition.y;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.group.removeFromParent();
    this.#clouds.dispose();
    // Restore fog only if ours is still installed (another owner may
    // have replaced it since).
    if (this.#manageFog && this.#scene && this.#scene.fog === this.#installedFog) {
      this.#scene.fog = this.#previousFog;
    }
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        const material = object.material;
        if (Array.isArray(material)) for (const entry of material) entry.dispose();
        else material.dispose();
      }
    });
  }

  #updateDomeGradient(elevation: number, palette: SkyPalette): void {
    if (Math.abs(elevation - this.#lastElevation) <= 0.0005) return;
    this.#lastElevation = elevation;
    const positions = this.#dome.geometry.getAttribute('position');
    const colors = this.#dome.geometry.getAttribute('color');
    for (let i = 0; i < positions.count; i++) {
      const heightFactor = Math.max(0, Math.min(1, (positions.getY(i) / this.#radius) * 1.6 + 0.12));
      this.#tmpColor.lerpColors(palette.horizon, palette.zenith, Math.pow(heightFactor, 0.75));
      colors.setXYZ(i, this.#tmpColor.r, this.#tmpColor.g, this.#tmpColor.b);
    }
    colors.needsUpdate = true;
  }

  #updateSunMoon(t: number, elevation: number, palette: SkyPalette): void {
    const angle = (t - 0.25) * Math.PI * 2;
    const sunDirection = this.#tmpPosition.set(Math.cos(angle), Math.sin(angle), 0.35).normalize();
    const distance = this.#radius * 0.92;
    this.#sun.position.copy(sunDirection).multiplyScalar(distance);
    this.#tmpDirection.copy(sunDirection).negate();
    this.#sun.quaternion.setFromUnitVectors(this.#forwardAxis, this.#tmpDirection);
    this.#sun.material.color.copy(palette.sun);
    this.#sun.material.opacity = Math.max(0, Math.min(1, (elevation + 0.18) / 0.25));
    this.#moon.position.copy(sunDirection).multiplyScalar(-distance);
    this.#moon.quaternion.setFromUnitVectors(this.#forwardAxis, sunDirection);
    this.#moon.material.opacity = Math.max(0, Math.min(1, (-elevation + 0.05) / 0.3)) * 0.95;
    this.#stars.material.opacity = Math.max(0, Math.min(1, (-elevation - 0.02) / 0.35));
    this.#stars.visible = this.#stars.material.opacity > 0;
    this.#sun.visible = this.#sun.material.opacity > 0;
    this.#moon.visible = this.#moon.material.opacity > 0;
  }

  #updateClouds(palette: SkyPalette, dtSeconds: number): void {
    this.#clouds.material.color.copy(palette.cloud);
    this.#clouds.material.opacity = 0.25 + 0.5 * this.#daylight;
    for (let i = 0; i < this.#puffs.length; i++) {
      const puff = this.#puffs[i];
      if (!puff) continue;
      if (dtSeconds > 0) {
        puff.x += dtSeconds * 1.1;
        if (puff.x > CLOUD_SPREAD / 2) puff.x -= CLOUD_SPREAD;
      }
      this.#tmpMatrix.compose(
        this.#tmpPosition.set(puff.x, puff.y, puff.z),
        this.#tmpQuaternion.identity(),
        this.#tmpScale.set(puff.sx, puff.sy, puff.sz),
      );
      this.#clouds.setMatrixAt(i, this.#tmpMatrix);
    }
    this.#clouds.instanceMatrix.needsUpdate = true;
  }
}
