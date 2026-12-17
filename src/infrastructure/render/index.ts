/**
 * Renderer public API for the integrator. Everything three-related is
 * imported from 'three/webgpu' (TSL node materials, one core copy);
 * the mesher kernel is pure and worker/Rust-seam ready.
 */
export {
  ATLAS_COLS,
  ATLAS_ROWS,
  LIQUID_SURFACE_HEIGHT,
  TILE_INDEX,
  TILE_NAMES,
  TILE_PX,
  TRANSPARENCY,
  buildBlockTable,
  meshChunk,
  tileUvRect,
} from './mesher-kernel';
export type {
  BlockRenderInfo,
  BlockTable,
  BlockTableSource,
  ChunkMesh,
  MeshBuffers,
  MeshChunkInput,
  TileName,
  TileUvRect,
  TransparencyClass,
} from './mesher-kernel';
export { Particles } from './particles';
export type { BurstOptions, ParticleOptions } from './particles';
export { Sky } from './sky';
export type { SkyOptions, Vec3Like } from './sky';
export {
  ATLAS_HEIGHT,
  ATLAS_WIDTH,
  createAtlasTexture,
  generateAtlasPixels,
  getTileIconDataUrl,
  tileUvByName,
} from './texture-atlas';
export type { AtlasPixels } from './texture-atlas';
export { ViewModel } from './viewmodel';
export type { ViewModelOptions } from './viewmodel';
export { DEFAULT_CHUNK_SIZE, WorldRenderer } from './world-renderer';
export type { WorldLike, WorldRendererOptions, WorldRendererStats } from './world-renderer';
