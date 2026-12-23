import type { Server } from "node:http";
import { createServer, type Plugin, type ViteDevServer } from "vite";

/** Serves the sample app below /sample/ while developing, as the build puts it there. Starts it on first use. */
export function serveSample(): Plugin {
  let sample: Promise<ViteDevServer> | undefined;
  return {
    name: "serve-sample",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith("/sample/")) return next();
        sample ??= createServer({
          configFile: "vite.sample.config.ts",
          server: {
            middlewareMode: true,
            hmr: server.httpServer ? { server: server.httpServer as Server } : false,
            // In this mode Vite reloads every page when any .html file changes, and the UI tests write some to build/.
            watch: { ignored: ["**/src-tauri/**", "**/build/**", "**/dist/**", "**/docs-site/**"] },
          },
        });
        sample.then(({ middlewares }) => middlewares(req, res, next), next);
      });
      server.httpServer?.once("close", () => void sample?.then((started) => started.close()));
    },
  };
}
