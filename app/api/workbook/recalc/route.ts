import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/config";
import { handleRecalc } from "@/workers/workbook-calculation/handler";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Server-side recalculation. Proxies to WORKBOOK_WORKER_URL when configured (container), else runs in-process. */
export async function POST(req: Request) {
  if (!rateLimit(`recalc:${clientKey(req)}`, 20, 60_000).ok) return NextResponse.json({ error: "rate limited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > 36_000_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  const env = serverEnv();
  const body = await req.text();
  if (env.WORKBOOK_WORKER_URL) {
    const r = await fetch(`${env.WORKBOOK_WORKER_URL.replace(/\/$/, "")}/recalc`, { method: "POST", headers: { "Content-Type": "application/json", "x-worker-secret": env.WORKBOOK_WORKER_SECRET ?? "" }, body, signal: AbortSignal.timeout(30_000) });
    return new NextResponse(await r.text(), { status: r.status, headers: { "Content-Type": "application/json" } });
  }
  try {
    return NextResponse.json(await handleRecalc(JSON.parse(body)));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 });
  }
}
