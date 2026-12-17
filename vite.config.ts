import { redact } from '@tanstack/redact/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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
  plugins: [react(), redact()],
  build: {
    target: 'es2022',
    // Bundle size is reported, never gated (2026-12-17); limit sits above
    // the lazy game chunk so builds stay warning-free.
    chunkSizeWarningLimit: 1024,
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
