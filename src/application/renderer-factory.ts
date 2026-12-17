import * as THREE from 'three';

/**
 * Single seam where the graphics backend is chosen (Dependency Inversion:
 * nothing downstream imports a concrete renderer).
 *
 * To move to WebGPU later, import WebGPURenderer from
 * 'three/addons/renderers/webgpu/WebGPURenderer.js', make this async, await
 * renderer.init() and return it - no other module changes.
 */
export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2));
  return renderer;
}
