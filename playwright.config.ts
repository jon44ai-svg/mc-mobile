import { defineConfig, devices } from '@playwright/test';

/**
 * E2E smoke suite. Serves the production build (typecheck + vite build, then
 * vite preview) so what is tested is what ships. Headless Chromium needs
 * SwiftShader flags for WebGL in VMs/containers without a GPU.
 */
const PORT = 4173;
// Optional override (e.g. reuse Puppeteer's Chrome where the Playwright
// browser download is unavailable); normally unset after `bun run setup:browsers`.
const executablePath = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: process.env['CI'] !== undefined,
  retries: process.env['CI'] !== undefined ? 2 : 0,
  reporter: process.env['CI'] !== undefined ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      ...(executablePath !== undefined ? { executablePath } : {}),
    },
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    // Mobile-first game: the touch layout gets its own project/viewport.
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `bun run build && bun run preview --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: process.env['CI'] === undefined,
    timeout: 120_000,
  },
});
