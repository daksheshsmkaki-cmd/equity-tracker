/**
 * Standalone workbook calculation worker (container). `npm run worker:workbook`
 * POST /recalc with header `x-worker-secret: $WORKBOOK_WORKER_SECRET`.
 * Resource limits: request body ≤ 36 MB, one job at a time per process, 20 s timeout, no outbound network use.
 */
import http from "node:http";
import { handleRecalc } from "./handler";

const PORT = Number(process.env.PORT ?? 8787);
const SECRET = process.env.WORKBOOK_WORKER_SECRET;
let busy = false;

http
  .createServer(async (req, res) => {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health") return send(200, { ok: true });
    if (req.method !== "POST" || req.url !== "/recalc") return send(404, { error: "not found" });
    if (!SECRET || req.headers["x-worker-secret"] !== SECRET) return send(401, { error: "unauthorized" });
    if (busy) return send(429, { error: "busy" });
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 36_000_000) {
        send(413, { error: "too large" });
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", async () => {
      if (res.writableEnded) return;
      busy = true;
      try {
        send(200, await handleRecalc(JSON.parse(Buffer.concat(chunks).toString("utf8"))));
      } catch (e) {
        send(400, { error: e instanceof Error ? e.message : "failed" });
      } finally {
        busy = false;
      }
    });
  })
  .listen(PORT, () => console.log(`workbook worker listening on :${PORT}`));
