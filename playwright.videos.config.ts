import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.DEMO_PORT ?? 5199)

export default defineConfig({
  testDir: 'tests/ui',
  testMatch: 'use-cases.ui.ts',
  outputDir: 'build/ui-tests/video-results',
  globalSetup: './tests/ui/warmup.ts',
  reporter: 'list',
  retries: 0,
  workers: 1,
  timeout: 90_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'UTC',
    actionTimeout: 15_000,
    video: {
      mode: 'on',
      size: { width: 1440, height: 900 },
    },
  },
  webServer: {
    command: 'bun run demo',
    env: { DEMO_PORT: String(port) },
    url: `http://127.0.0.1:${port}/demo.html`,
    reuseExistingServer: false,
  },
})
