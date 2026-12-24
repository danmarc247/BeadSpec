import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// `bun run screenshots:tour`: pictures of every view and dialog. See tests/ui/tour.pictures.ts.
export default defineConfig(base, {
  testMatch: "tour.pictures.ts",
  use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
});
