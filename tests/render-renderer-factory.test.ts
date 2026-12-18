import type * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createRenderer } from '../src/application/renderer-factory';
import type { RendererParams } from '../src/application/renderer-factory';

interface FakeRenderer {
  backend: { isWebGPUBackend: boolean };
  onDeviceLost: (info: { api: string; message: string; reason: string | null }) => void;
  onError: (message: string) => void;
  init: () => Promise<void>;
  dispose: () => Promise<void>;
  setAnimationLoop: (loop: unknown) => Promise<void>;
  setPixelRatio: (ratio: number) => void;
  disposed: boolean;
  loopStopped: boolean;
}

function fakeRenderer(behavior: { init: (self: FakeRenderer) => Promise<void>; webgpu?: boolean }): FakeRenderer {
  const self: FakeRenderer = {
    backend: { isWebGPUBackend: behavior.webgpu ?? true },
    onDeviceLost: () => undefined,
    onError: () => undefined,
    init: () => behavior.init(self),
    dispose: () => {
      self.disposed = true;
      return Promise.resolve();
    },
    setAnimationLoop: () => {
      self.loopStopped = true;
      return Promise.resolve();
    },
    setPixelRatio: () => undefined,
    disposed: false,
    loopStopped: false,
  };
  return self;
}

const canvas = {} as HTMLCanvasElement;

/** createRenderer seam: fakes queued per attempt, params recorded. */
function seam(fakes: FakeRenderer[], params: RendererParams[] = []) {
  let index = 0;
  return (p: RendererParams): THREE.WebGPURenderer => {
    params.push(p);
    const fake = fakes[index++];
    if (!fake) throw new Error('unexpected extra renderer attempt');
    return fake as unknown as THREE.WebGPURenderer;
  };
}

const failingRenderer = (): FakeRenderer => fakeRenderer({ init: () => Promise.reject(new Error('no adapter')) });

describe('createRenderer fallback recovery', () => {
  it('init hang times out and retries with WebGL2 forced', async () => {
    const hung = fakeRenderer({ init: () => new Promise<void>(() => undefined) });
    const ok = fakeRenderer({ init: () => Promise.resolve(), webgpu: false });
    const params: RendererParams[] = [];
    const handle = await createRenderer(canvas, {
      search: '',
      initTimeoutMs: 20,
      createRenderer: seam([hung, ok], params),
    });
    expect(params.map((p) => p.forceWebGL)).toEqual([false, true]);
    expect(handle.backend).toBe('webgl');
    expect(handle.forcedWebGL).toBe(true);
    expect(handle.deviceLost).toBe(false);
    expect(hung.disposed).toBe(true);
    await handle.dispose();
  });

  it('device lost during init retries WebGL2 without notifying the app', async () => {
    const lost = fakeRenderer({
      init: (self) => {
        self.onDeviceLost({ api: 'WebGPU', message: 'gone', reason: null });
        return Promise.resolve();
      },
    });
    const ok = fakeRenderer({ init: () => Promise.resolve(), webgpu: false });
    let notified = 0;
    const handle = await createRenderer(canvas, {
      search: '',
      onDeviceLost: () => notified++,
      createRenderer: seam([lost, ok]),
    });
    expect(notified).toBe(0); // recovered: app must not pause/fatal
    expect(handle.backend).toBe('webgl');
    expect(handle.deviceLost).toBe(false);
    await handle.dispose();
  });

  it('rejects when the WebGL2 retry also fails (no loop on dead device)', async () => {
    await expect(
      createRenderer(canvas, { search: '', createRenderer: seam([failingRenderer(), failingRenderer()]) }),
    ).rejects.toThrow(/WebGL2 fallback failed/);
  });

  it('forced WebGL does not retry', async () => {
    const params: RendererParams[] = [];
    const bad = fakeRenderer({ init: () => Promise.reject(new Error('no webgl')) });
    await expect(createRenderer(canvas, { search: '?webgl', createRenderer: seam([bad], params) })).rejects.toThrow(
      'no webgl',
    );
    expect(params).toHaveLength(1);
  });

  it('post-init device loss stops the loop and notifies once', async () => {
    const ok = fakeRenderer({ init: () => Promise.resolve() });
    const seen: string[] = [];
    const handle = await createRenderer(canvas, {
      search: '',
      onDeviceLost: (info) => seen.push(info.api),
      createRenderer: seam([ok]),
    });
    ok.onDeviceLost({ api: 'WebGPU', message: 'gone', reason: null });
    ok.onDeviceLost({ api: 'WebGPU', message: 'again', reason: null });
    expect(seen).toEqual(['WebGPU']);
    expect(handle.deviceLost).toBe(true);
    expect(ok.loopStopped).toBe(true);
    // Late subscriber is told immediately, existing ones not re-notified.
    const late: string[] = [];
    handle.onDeviceLost((info) => late.push(info.api));
    expect(late).toEqual(['WebGPU']);
    expect(seen).toEqual(['WebGPU']);
    await handle.dispose();
  });

  it('dispose is shared across concurrent callers', async () => {
    const ok = fakeRenderer({ init: () => Promise.resolve() });
    let disposeCalls = 0;
    ok.dispose = () => {
      disposeCalls++;
      return Promise.resolve();
    };
    const handle = await createRenderer(canvas, { search: '', createRenderer: seam([ok]) });
    await Promise.all([handle.dispose(), handle.dispose()]);
    expect(disposeCalls).toBe(1);
  });
});
