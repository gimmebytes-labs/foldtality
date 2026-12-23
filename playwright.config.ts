import { defineConfig, devices } from '@playwright/test';

// On macOS (Mac mini, Apple M6) run on the real GPU via ANGLE Metal: SwiftShader needs ~1.3 s
// per frame there with all GLBs loaded, so most tests hit the 30 s timeout. Set
// PW_SOFTWARE_GL=1 to force the software renderer anyway.
const GPU_ARGS = process.platform === 'darwin' && !process.env.PW_SOFTWARE_GL
  ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding',
     '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling']
  : [];

// PW_PORT: use another port when 5193 is taken by a stale dev server from another checkout.
const PORT = Number(process.env.PW_PORT ?? 5193);

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'on-first-retry',
    viewport: { width: 1280, height: 720 },
    launchOptions: { args: GPU_ARGS },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
});
