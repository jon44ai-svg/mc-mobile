import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config';

/**
 * Vitest inherits the Vite config (resolve/plugins) and only adds test
 * settings. `include` is pinned to tests/ so Playwright specs in e2e/ are
 * never swallowed by the unit runner.
 */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
      environment: 'node',
      globals: false,
    },
  }),
);
