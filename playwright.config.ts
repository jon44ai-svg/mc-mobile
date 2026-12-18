import { defineConfig, devices } from '@playwright/test';

/**
 * E2E smoke suite. Serves the production build (typecheck + vite build, then
 * vite preview) so what is tested is what ships. Headless Chromium needs
 * SwiftShader flags for WebGL in VMs/containers without a GPU.
 *
 * Projects force the WebGL backend via `?webgl` (project metadata `query`,
 * read by the specs) so CI results don't depend on whether the runner
 * happens to expose WebGPU. The WebGPU project is opt-in (E2E_WEBGPU=1,
 * local/manual, smoke spec only): headless WebGPU needs the
 * Vulkan/SwiftShader flags below plus a working Vulkan ICD, which CI
 * runners don't reliably provide, so it does not gate. The smoke spec
 * asserts hud.backend matches the project, so a silent WebGL fallback in
 * the WebGPU project fails instead of passing vacuously.
 */
// E2E_PORT lets parallel worktrees/agents run suites side by side without
// colliding on (or silently reusing) another checkout's preview server;
// reuseExistingServer is disabled whenever E2E_PORT is set (below).
const parsedPort = Number(process.env['E2E_PORT']);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 4173;
// Optional override (e.g. reuse Puppeteer's Chrome where the Playwright
// browser download is unavailable); normally unset after `bun run setup:browsers`.
const executablePath = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'];
const isCi = process.env['CI'] !== undefined;
// CI builds once in a prior step and sets E2E_SKIP_BUILD=1.
const webServerCommand =
  process.env['E2E_SKIP_BUILD'] === '1'
    ? `bun run preview --port ${PORT} --strictPort --host 127.0.0.1`
    : `bun run build && bun run preview --port ${PORT} --strictPort --host 127.0.0.1`;

const webglLaunch = {
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  ...(executablePath !== undefined ? { executablePath } : {}),
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // SwiftShader boot + terrain gen can exceed the 5s default on loaded
  // runners; assertions still fail fast on real breakage via polling.
  expect: { timeout: 15_000 },
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  ...(isCi ? { workers: 2 } : {}),
  reporter: isCi ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: webglLaunch,
  },
  projects: [
    {
      name: 'desktop-webgl',
      metadata: { query: '?webgl', backend: 'webgl' },
      use: { ...devices['Desktop Chrome'] },
    },
    // Mobile-first game: the touch layout gets its own projects/viewports.
    {
      name: 'mobile-webgl',
      metadata: { query: '?webgl', backend: 'webgl' },
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'mobile-landscape-webgl',
      metadata: { query: '?webgl', backend: 'webgl' },
      use: { ...devices['Pixel 7'], viewport: { width: 915, height: 412 } },
    },
    ...(process.env['E2E_WEBGPU'] === '1'
      ? [
          {
            name: 'mobile-webgpu',
            // Smoke only: backend boot/render proof, not the full suite.
            testMatch: '**/smoke.spec.ts',
            metadata: { query: '', backend: 'webgpu' },
            use: {
              ...devices['Pixel 7'],
              launchOptions: {
                args: [
                  '--enable-unsafe-webgpu',
                  '--enable-features=Vulkan',
                  '--use-angle=vulkan',
                  '--use-vulkan=swiftshader',
                  '--use-webgpu-adapter=swiftshader',
                ],
                ...(executablePath !== undefined ? { executablePath } : {}),
              },
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: webServerCommand,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !isCi && process.env['E2E_PORT'] === undefined,
    timeout: 120_000,
  },
});
