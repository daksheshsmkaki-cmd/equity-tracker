import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/config";
import { FileStore, runDisclosureMonitor } from "@/workers/disclosure-monitor/monitor";
import { seedWorkspace } from "@/lib/store/seed";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Scheduled monitoring endpoint. Requires `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends it automatically). */
export async function GET(req: Request) {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    // NOTE: on serverless hosts the file store is ephemeral; configure the Supabase-backed store for persistence (docs/MONITORING.md).
    const r = await runDisclosureMonitor(new FileStore(undefined, seedWorkspace), { holder: "cron" });
    return NextResponse.json({ status: r.sync.status, newFilings: r.newFilings.length, alertsCreated: r.sync.alertsCreated, at: r.sync.at });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Monitor failed" }, { status: 500 });
  }
}
