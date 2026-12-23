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
          server: { middlewareMode: true, hmr: server.httpServer ? { server: server.httpServer as Server } : false, watch: { ignored: ["**/src-tauri/**"] } },
        });
        sample.then(({ middlewares }) => middlewares(req, res, next), next);
      });
      server.httpServer?.once("close", () => void sample?.then((started) => started.close()));
    },
  };
}
