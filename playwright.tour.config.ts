import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// `bun run screenshots:tour`: pictures of every view and dialog. See tests/ui/tour.screenshots.ts.
export default defineConfig(base, {
  testMatch: "tour.screenshots.ts",
  use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
});
