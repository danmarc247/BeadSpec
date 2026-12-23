import { defineConfig, devices } from "@playwright/test";

const ci = Boolean(process.env.CI);
// Not the port of `bun run demo`, so the tests can run next to an open demo. Set
// DEMO_PORT to run the tests of two worktrees at once.
const port = Number(process.env.DEMO_PORT ?? 5198);

export default defineConfig({
  testDir: "tests/ui",
  // Not *.test.ts or *.spec.ts: Vitest would pick those up.
  testMatch: "*.ui.ts",
  outputDir: "build/ui-tests/results",
  globalSetup: "./tests/ui/warmup.ts",
  reporter: ci ? [["github"], ["html", { outputFolder: "build/ui-tests/report", open: "never" }]] : "list",
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: ci ? 2 : 4,
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    timezoneId: "UTC",
    actionTimeout: 10_000,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "bun run demo",
    env: { DEMO_PORT: String(port) },
    url: `http://127.0.0.1:${port}/demo.html`,
    // Never test a server started from another worktree.
    reuseExistingServer: false,
  },
});
