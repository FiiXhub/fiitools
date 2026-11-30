import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApiApp } from "./server/app.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

export async function createApp() {
  const app = await createApiApp();

  // Vite middleware in development or static dist/ in standalone production
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });

    // Prevent @vite/client from opening a doomed WebSocket on port 24678 behind reverse proxies
    app.get("/@vite/client", async (req: Request, res: Response, next) => {
      try {
        const result = await vite.transformRequest(req.originalUrl);
        if (result?.code) {
          const patched = result.code.replace(
            "transport.connect(createHMRHandler(handleMessage));",
            "/* HMR WebSocket disabled */"
          );
          res
            .status(200)
            .setHeader("Content-Type", "application/javascript; charset=utf-8")
            .send(patched);
          return;
        }
      } catch {
        // Fallback to Vite middleware if transform fails
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }

  return app;
}

export const appPromise = createApp();

async function startServer() {
  const app = await appPromise;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`FiiTools server aktif di http://localhost:${PORT}`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer().catch((err) => {
    console.error("Gagal menjalankan server FiiTools:", err);
    process.exit(1);
  });
}
