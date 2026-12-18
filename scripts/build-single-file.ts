/**
 * Single-file playable build: one self-contained HTML file that boots
 * from `file://` (no server, no sibling assets).
 *
 * How it differs from the normal `dist/` build, and why:
 * - `inlineDynamicImports` + `cssCodeSplit: false` + a huge
 *   `assetsInlineLimit` collapse JS/CSS/assets into one chunk, which
 *   this script inlines into `index.html`.
 * - `VITE_SINGLE_FILE=1` is defined at build time: the shell skips
 *   service-worker registration (no PWA in a lone file) and the game
 *   forces synchronous main-thread meshing (`useWorkers: false`),
 *   because a module worker cannot load from `file://`. The worker
 *   spawn expression is also transformed out so Vite does not emit a
 *   dangling worker asset reference.
 * - `public/` is not copied: the manifest link is dropped, the favicon
 *   and the title-screen logo (`./icons/logo-512.png`, referenced by
 *   path in screens.tsx) are inlined as data URIs.
 *
 * Usage:
 *   bun run build:single [-- --out <path.html>]
 * Default out: ~/workspace/your_files/mc-mobile/voxel-sandbox.html
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { redact } from '@tanstack/redact/vite';
import react from '@vitejs/plugin-react';
import { build, type Plugin } from 'vite';

const ROOT = process.cwd();
const WORKER_SPAWN = "new Worker(new URL('./mesher-worker.ts', import.meta.url), { type: 'module' })";

function fail(message: string): never {
  throw new Error(`build-single-file: ${message}`);
}

/** Remove the mesher-worker spawn so no worker asset is emitted/referenced. */
function stripWorkerSpawn(): Plugin {
  let replaced = false;
  return {
    name: 'voxel-single-file-strip-worker',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('world-renderer.ts')) return null;
      if (!code.includes(WORKER_SPAWN)) {
        fail(`worker spawn expression not found in ${id}; update WORKER_SPAWN in this script`);
      }
      replaced = true;
      return code.replace(
        WORKER_SPAWN,
        "((): Worker => { throw new Error('mesher workers are disabled in the single-file build'); })()",
      );
    },
    buildEnd() {
      if (!replaced) fail('world-renderer.ts was never transformed; worker spawn not stripped');
    },
  };
}

async function dataUri(path: string, mime: string): Promise<string> {
  const bytes = await readFile(path);
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = resolve(
    outIdx >= 0 && args[outIdx + 1]
      ? (args[outIdx + 1] as string)
      : join(homedir(), 'workspace/your_files/mc-mobile/voxel-sandbox.html'),
  );
  const outDir = join(tmpdir(), `voxel-single-file-${process.pid}`);

  await build({
    root: ROOT,
    configFile: false,
    base: './',
    publicDir: false,
    plugins: [stripWorkerSpawn(), react(), redact()],
    define: { 'import.meta.env.VITE_SINGLE_FILE': JSON.stringify('1') },
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2022',
      assetsInlineLimit: 100_000_000,
      cssCodeSplit: false,
      chunkSizeWarningLimit: 4096,
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });

  const assets = await readdir(join(outDir, 'assets'));
  const jsAssets = assets.filter((name) => name.endsWith('.js'));
  const cssAssets = assets.filter((name) => name.endsWith('.css'));
  const otherAssets = assets.filter((name) => !name.endsWith('.js') && !name.endsWith('.css'));
  if (jsAssets.length !== 1) fail(`expected exactly 1 JS asset, got: ${assets.join(', ')}`);
  if (otherAssets.length > 0) fail(`unexpected non-inlined assets: ${otherAssets.join(', ')}`);

  let html = await readFile(join(outDir, 'index.html'), 'utf8');

  // Inline CSS (replace the stylesheet link), or drop it if none emitted.
  for (const css of cssAssets) {
    const cssText = await readFile(join(outDir, 'assets', css), 'utf8');
    const linkPattern = new RegExp(`<link[^>]*href="\\./assets/${css}"[^>]*>`);
    if (!linkPattern.test(html)) fail(`stylesheet link for ${css} not found in index.html`);
    html = html.replace(linkPattern, () => `<style>${cssText}</style>`);
  }

  // Inline JS (replace the module script tag). Escape `</script>` inside
  // string literals so the inline script cannot terminate early.
  const jsName = jsAssets[0] as string;
  let js = await readFile(join(outDir, 'assets', jsName), 'utf8');
  const logoUri = await dataUri(join(ROOT, 'public/icons/logo-512.png'), 'image/png');
  if (!js.includes('./icons/logo-512.png')) fail('title logo path not found in bundle; update this script');
  js = js.replaceAll('./icons/logo-512.png', logoUri);
  js = js.replaceAll('</script', '<\\/script');
  const scriptPattern = new RegExp(`<script[^>]*src="\\./assets/${jsName}"[^>]*></script>`);
  if (!scriptPattern.test(html)) fail(`script tag for ${jsName} not found in index.html`);
  html = html.replace(scriptPattern, () => `<script type="module">${js}</script>`);

  // PWA/head links: drop the manifest + apple-touch-icon, inline favicon.
  html = html.replace(/<link rel="manifest"[^>]*>\s*/, '');
  html = html.replace(/<link rel="apple-touch-icon"[^>]*>\s*/, '');
  html = html.replace(/<link rel="icon" href="\.\/icons\/icon-192\.png"[^>]*>\s*/, '');
  const faviconUri = await dataUri(join(ROOT, 'public/icons/favicon-64.png'), 'image/png');
  html = html.replace('./icons/favicon-64.png', faviconUri);

  // No external references may remain (data URIs and anchors are fine).
  const external = [...html.matchAll(/(?:src|href)="(?!data:|#)([^"]+)"/g)].map((m) => m[1]);
  if (external.length > 0) fail(`external references remain: ${external.join(', ')}`);
  if (html.includes('mesher-worker')) fail('mesher-worker reference remains in single-file output');
  if (html.includes('sw.js')) fail('service-worker reference remains in single-file output');

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, html);
  console.log(`build-single-file: wrote ${outPath} (${html.length.toLocaleString('en-US')} bytes)`);
}

await main();
