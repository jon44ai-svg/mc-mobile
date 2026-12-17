import { defineConfig } from 'vite';

/**
 * `base: './'` keeps the production build portable: dist/ can be served from
 * any directory (nginx root, /hermes/data, a USB stick) without rewriting
 * asset URLs. This is what makes `dist/` a self-contained artifact.
 */
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 700,
  },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
