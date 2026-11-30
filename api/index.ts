import type { IncomingMessage, ServerResponse } from "node:http";
import { createApiApp } from "../server/app.ts";

const appPromise = createApiApp();

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await appPromise;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      res.once("finish", done);
      res.once("close", done);

      app(req as never, res as never, (err?: unknown) => {
        if (!res.headersSent) {
          res.statusCode = err ? 500 : 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(
            JSON.stringify({
              error: err
                ? err instanceof Error
                  ? err.message
                  : "Internal server error"
                : "Endpoint API tidak ditemukan.",
            })
          );
        }
        done();
      });
    });
  } catch (err) {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error:
            err instanceof Error
              ? `Gagal inisialisasi server: ${err.message}`
              : "Gagal inisialisasi server.",
        })
      );
    }
  }
}
