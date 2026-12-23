import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// `bun run screenshots`: documentation images, not tests. See tests/ui/docs.screenshots.ts.
export default defineConfig(base, {
  testMatch: "*.screenshots.ts",
  // Has its own window size: playwright.tour.config.ts.
  testIgnore: "tour.screenshots.ts",
  use: { viewport: { width: 1280, height: 832 }, deviceScaleFactor: 2 },
});
