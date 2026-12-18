import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { redact } from '@tanstack/redact/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Build-generated service-worker precache (2026-12-18): after the bundle
 * (and public/ copy) lands in dist, collect every file the app needs
 * offline — index.html, manifest, icons, and all hashed assets including
 * the lazy game chunk + mesher worker — hash their contents into the SW
 * version, and rewrite the placeholders in dist/sw.js. A changed asset
 * therefore always yields a new SW script + new versioned caches, while
 * the SW itself (no skipWaiting on install) lets open sessions finish on
 * the old version. Exported for unit tests.
 */
export function collectPrecache(outDir: string): { version: string; entries: string[] } {
  const files: string[] = [];
  const walk = (dir: string): void => {
    // oxlint-disable-next-line unicorn/no-array-sort -- fresh array; lib is ES2022 (no toSorted)
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(outDir);
  const entries = ['./'];
  const hash = createHash('sha256');
  for (const path of files) {
    const rel = relative(outDir, path).split(sep).join('/');
    if (rel === 'sw.js') continue; // the SW never precaches itself
    entries.push(`./${rel}`);
    hash.update(rel);
    hash.update(readFileSync(path));
  }
  return { version: hash.digest('hex').slice(0, 12), entries };
}

function precacheServiceWorker(): Plugin {
  let outDir = '';
  return {
    name: 'voxel-precache-sw',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const { version, entries } = collectPrecache(outDir);
      const swPath = join(outDir, 'sw.js');
      const source = readFileSync(swPath, 'utf8');
      if (!source.includes('__SW_VERSION__') || !source.includes('/*__PRECACHE_MANIFEST__*/ []')) {
        throw new Error('dist/sw.js is missing precache placeholders; refusing to ship an unversioned SW');
      }
      writeFileSync(
        swPath,
        source
          .replace('__SW_VERSION__', version)
          .replace('/*__PRECACHE_MANIFEST__*/ []', JSON.stringify(entries, null, 2)),
      );
    },
  };
}

/**
 * `base: './'` keeps the production build portable: dist/ can be served from
 * any directory (nginx root, /hermes/data, a USB stick) without rewriting
 * asset URLs. This is what makes `dist/` a self-contained artifact.
 * Hash routing (see src/presentation/react/router.tsx) matches: no SPA
 * fallback is required from the static host.
 *
 * Redact swaps react/react-dom at bundle time (app code keeps `react`
 * imports); it is `enforce: 'pre'` internally, listed after react() per
 * TanStack's Vite example. Synchronous rendering only — no transitions /
 * optimistic / concurrent APIs in shell code.
 */
export default defineConfig({
  base: './',
  plugins: [react(), redact(), precacheServiceWorker()],
  build: {
    target: 'es2022',
    // Bundle size is reported, never gated (2026-12-17); limit sits above
    // the lazy game chunk so builds stay warning-free.
    chunkSizeWarningLimit: 1024,
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
