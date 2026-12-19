#!/usr/bin/env node
/**
 * Copies the repo-root web build (`dist/`, produced by `bun run build` at
 * the repo root) into `apps/spike-webview/web-dist/` (gitignored, generated).
 * The config plugin then copies `web-dist/` into the generated Android
 * project's assets at prebuild time.
 *
 * Usage: node scripts/sync-web-dist.mjs [--dry-run]
 */
import { cpSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(appDir, '..', '..');
const distDir = path.join(repoRoot, 'dist');
const destDir = path.join(appDir, 'web-dist');
const dryRun = process.argv.includes('--dry-run');

function listFiles(dir, prefix = '') {
  const entries = readdirSync(dir, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...listFiles(path.join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

if (!existsSync(path.join(distDir, 'index.html'))) {
  process.stderr.write(
    `sync-web-dist: ${path.join(distDir, 'index.html')} not found.\n` +
      'Build the web game first: run `bun run build` at the repo root.\n',
  );
  process.exit(1);
}

// The game is served from a subpath (/assets/web/), so every asset URL must
// be relative. Vite `base: './'` guarantees this; fail loudly if it regresses.
const indexHtml = readFileSync(path.join(distDir, 'index.html'), 'utf8');
const absoluteRefs = [...indexHtml.matchAll(/(?:src|href)="\/(?!\/)[^"]*"/g)].map((match) => match[0]);
if (absoluteRefs.length > 0) {
  process.stderr.write(
    `sync-web-dist: dist/index.html contains absolute asset paths (${absoluteRefs.join(', ')}).\n` +
      "They would 404 under /assets/web/. Keep vite `base: './'`.\n",
  );
  process.exit(1);
}

const files = listFiles(distDir);
let totalBytes = 0;
for (const file of files) {
  const size = statSync(path.join(distDir, file)).size;
  totalBytes += size;
  process.stdout.write(`${dryRun ? '[dry-run] ' : ''}${file} (${size} bytes)\n`);
}

if (!dryRun) {
  // Overwrite-copy only: stale hashed chunks from older local builds may
  // linger in web-dist/ (harmless; CI always starts from a clean checkout).
  cpSync(distDir, destDir, { recursive: true, force: true });
}

process.stdout.write(
  `sync-web-dist: ${dryRun ? 'would copy' : 'copied'} ${files.length} files, ${totalBytes} bytes ` +
    `from ${distDir} to ${destDir}\n`,
);
