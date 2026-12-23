import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// `bun run visual:windows -- --demo`: the documentation scenarios in the Edge of a Windows
// machine, at its default window size and a large one, for each display scaling.
const scales = (process.env.DEMO_SCALES ?? "1.5").split(",").map(Number);
const sizes = [
  { width: 800, height: 600 },
  { width: 1440, height: 900 },
];

// Not defineConfig(base, {...}): that would start the base config's server as well.
export default defineConfig({
  ...base,
  testMatch: "*.screenshots.ts",
  timeout: 45_000,
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:5197",
    launchOptions: { executablePath: process.env.EDGE_PATH, args: ["--disable-extensions", "--disable-sync"] },
  },
  projects: scales.flatMap(scale => sizes.map(viewport => ({
    name: `${viewport.width}x${viewport.height}-${Math.round(scale * 100)}`,
    use: { viewport, deviceScaleFactor: scale },
  }))),
  // tests/ui/demo.ts answers every request from DEMO_FILES.
  webServer: undefined,
});
