import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/config";
import { fetchDailyBars } from "@/lib/data-providers/market";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
const cache = new Map<string, { at: number; data: unknown }>();

export async function GET(req: Request) {
  const ticker = (new URL(req.url).searchParams.get("ticker") ?? "").toUpperCase();
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(ticker)) return NextResponse.json({ error: "Invalid ticker" }, { status: 400 });
  const env = serverEnv();
  if (!env.MARKET_DATA_PROVIDER || !env.MARKET_DATA_API_KEY)
    return NextResponse.json({ error: "No licensed market-data provider is configured. Upload a CSV/XLSX price history or set MARKET_DATA_PROVIDER and MARKET_DATA_API_KEY.", bars: [] }, { status: 404 });
  if (!rateLimit(`prices:${clientKey(req)}`, 20, 60_000).ok) return NextResponse.json({ error: "rate limited" }, { status: 429 });
  const hit = cache.get(ticker);
  if (hit && Date.now() - hit.at < 6 * 3600 * 1000) return NextResponse.json(hit.data);
  try {
    const data = await fetchDailyBars(env.MARKET_DATA_PROVIDER, env.MARKET_DATA_API_KEY, ticker);
    cache.set(ticker, { at: Date.now(), data });
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ error: `Market data provider error: ${e instanceof Error ? e.message : "unknown"}`, bars: [] }, { status: 502 });
  }
}
