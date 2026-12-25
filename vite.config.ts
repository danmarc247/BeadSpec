/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { serveSample } from "./vite.sample.serve.ts";
import { resolve } from "path";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), serveSample()],

  // Loading the app takes seconds on a busy machine. The limit is there to end a test that hangs.
  test: { testTimeout: 60_000, hookTimeout: 60_000 },

  // Multi-page app: main window + quick-capture window.
  // Rely on Rolldown's default chunk consolidation (2 startup chunks for `main`, guarded by
  // src/demo/productionBuild.test.ts) rather than custom codeSplitting groups, which split startup
  // across dozens of small files.
  build: {
    target: "es2022",
    reportCompressedSize: false,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        "quick-capture": resolve(import.meta.dirname, "quick-capture.html"),
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
