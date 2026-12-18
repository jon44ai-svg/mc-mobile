import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

/**
 * The SW runs on a shared github.io origin: Cache Storage there holds
 * other projects' caches too. Activate/fetch must never delete or serve
 * from caches outside our `voxel-` prefix.
 */

type Handler = (event: never) => void;

interface FakeCache {
  readonly entries: Map<string, string>;
  match(request: unknown): Promise<string | undefined>;
  put(request: unknown, response: string): Promise<void>;
  addAll(urls: readonly string[]): Promise<void>;
}

function makeCache(): FakeCache {
  const entries = new Map<string, string>();
  return {
    entries,
    match: (request) => Promise.resolve(entries.get(String(request))),
    put: (request, response) => {
      entries.set(String(request), response);
      return Promise.resolve();
    },
    addAll: (urls) => {
      for (const url of urls) entries.set(url, 'precached');
      return Promise.resolve();
    },
  };
}

function loadServiceWorker() {
  const stores = new Map<string, FakeCache>();
  const caches = {
    open: (name: string) => {
      let cache = stores.get(name);
      if (!cache) {
        cache = makeCache();
        stores.set(name, cache);
      }
      return Promise.resolve(cache);
    },
    keys: () => Promise.resolve([...stores.keys()]),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
    // Global match searches every cache on the origin (the bug surface).
    match: (request: unknown) => {
      for (const cache of stores.values()) {
        const hit = cache.entries.get(String(request));
        if (hit !== undefined) return Promise.resolve(hit);
      }
      return Promise.resolve(undefined);
    },
  };
  const handlers = new Map<string, Handler>();
  const self = {
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    clients: { claim: () => Promise.resolve() },
    skipWaiting: () => Promise.resolve(),
    location: { origin: 'https://example.github.io' },
  };
  const source = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
  // Run the shipped SW source in a vm sandbox with only its SW globals.
  runInNewContext(source, { self, caches, URL, fetch: () => Promise.reject(new Error('offline')) });
  return { stores, caches, handlers };
}

async function dispatch(handlers: Map<string, Handler>, type: string, event: object): Promise<void> {
  const handler = handlers.get(type);
  if (!handler) throw new Error(`no ${type} handler`);
  let waited: Promise<unknown> = Promise.resolve();
  handler({ ...event, waitUntil: (p: Promise<unknown>) => (waited = p) } as never);
  await waited;
}

describe('service worker cache scoping', () => {
  it('activate deletes only stale voxel- caches, not other apps', async () => {
    const { stores, caches, handlers } = loadServiceWorker();
    await caches.open('other-app-shell-v1');
    await caches.open('voxel-shell-oldversion');
    await caches.open('voxel-runtime-oldversion');
    await dispatch(handlers, 'install', {});
    await dispatch(handlers, 'activate', {});
    const names = await caches.keys();
    expect(names).toContain('other-app-shell-v1');
    expect(names).not.toContain('voxel-shell-oldversion');
    expect(names).not.toContain('voxel-runtime-oldversion');
    expect(names.some((n) => n.startsWith('voxel-shell-'))).toBe(true);
    expect(stores.get('other-app-shell-v1')).toBeDefined();
  });

  it('fetch never serves another app cache entry', async () => {
    const { caches, handlers } = loadServiceWorker();
    const foreign = await caches.open('other-app-shell-v1');
    await foreign.put('./index.html', 'foreign shell');
    let responded: Promise<unknown> | undefined;
    const handler = handlers.get('fetch');
    if (!handler) throw new Error('no fetch handler');
    handler({
      request: { method: 'GET', mode: 'navigate', url: 'https://example.github.io/mc-mobile/' },
      respondWith: (p: Promise<unknown>) => (responded = p),
    } as never);
    // Offline + no own shell cached: must fail, not serve the foreign shell.
    await expect(responded).rejects.toThrow('offline');
  });
});
