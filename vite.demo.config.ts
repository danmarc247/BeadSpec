import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { serveSample } from "./vite.sample.serve.ts";

const port = Number(process.env.DEMO_PORT ?? 5199);

/** index.html is the real app, which only works inside Tauri. Send visitors to the demo. */
const openDemoPage: Plugin = {
  name: "open-demo-page",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const [path, query] = (req.originalUrl ?? "").split("?");
      if (path !== "/") return next();
      res.writeHead(302, { Location: `/demo.html${query ? `?${query}` : ""}` }).end();
    });
  },
};

// The app in a normal browser with a fake backend (src/demo). Development only:
// `vite build` uses vite.config.ts, which does not know about demo.html.
export default defineConfig({
  plugins: [react(), openDemoPage, serveSample()],
  clearScreen: false,
  cacheDir: "node_modules/.vite-demo",
  // Find every dependency at startup, so the page does not reload while a test runs.
  optimizeDeps: { entries: ["demo.html", "src/main.tsx", "src/quick-capture.tsx"] },
  server: { port, strictPort: true, host: "127.0.0.1", watch: { ignored: ["**/src-tauri/**", "**/build/**"] } },
});
