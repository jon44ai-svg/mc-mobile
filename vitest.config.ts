import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config';

// Inherits the Vite config (resolve/plugins). `include` excludes e2e/ so
// Playwright specs are never swallowed by the unit runner. Coverage is
// report-only (no thresholds yet): `bun run test:coverage`. Coverage
// instrumentation slows the heavy worldgen tests past the default 5s
// timeout, so coverage runs get a longer one; plain runs keep 5s.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
      environment: 'node',
      globals: false,
      testTimeout: process.argv.includes('--coverage') ? 60_000 : 5_000,
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json-summary'],
        reportOnFailure: true,
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.d.ts', 'src/main.tsx'],
      },
    },
  }),
);
