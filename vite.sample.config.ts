import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Takes the way to the real backend out of the sample app. Tauri puts its bridge into every
 * frame on Windows and locks it there, so replacing the bridge at run time is not enough:
 * the code of the sample only knows a bridge with another name, which the fake backend provides.
 */
const withoutBackend: Plugin = {
  name: "sample-without-backend",
  enforce: "pre",
  transform(code) {
    if (!code.includes("__TAURI_")) return null;
    return { code: code.replaceAll("__TAURI_", "__SAMPLE_"), map: null };
  },
};

// The app with the sample project, for the Learn page. It is a build of its own, next to the
// real app in dist/, so that nothing of it can end up there. src/sample/ explains more.
export default defineConfig({
  base: "/sample/",
  plugins: [withoutBackend, react()],
  clearScreen: false,
  publicDir: false,
  cacheDir: "node_modules/.vite-sample",
  build: { outDir: "dist/sample", emptyOutDir: true, rollupOptions: { input: "sample.html" } },
  optimizeDeps: {
    entries: ["sample.html", "src/main.tsx"],
    // Packages that are prepared in advance do not pass the plugin above.
    exclude: ["@tauri-apps/api", "@tauri-apps/plugin-opener", "@tauri-apps/plugin-store"],
  },
});
