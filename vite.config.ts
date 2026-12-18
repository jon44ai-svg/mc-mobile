import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import { redact } from '@tanstack/redact/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

// Precache manifest for dist/sw.js: content-hashed version + entry list
// rewritten into the SW placeholders after the bundle lands. A changed
// asset yields a new SW; no skipWaiting, so open sessions finish on the
// old version. Exported for unit tests.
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

// base './' keeps dist/ portable (any static directory, no SPA fallback;
// hash routing matches). Redact swaps react/react-dom at bundle time and
// is listed after react() per TanStack's Vite example.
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
