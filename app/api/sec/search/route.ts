import { NextResponse } from "next/server";
import { loadTickers } from "@/lib/data-providers/sec";
import { REAL_COMPANIES } from "@/lib/store/seed";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toUpperCase().slice(0, 40);
  if (!q) return NextResponse.json({ results: [] });
  if (!rateLimit(`sec-search:${clientKey(req)}`, 120, 60_000).ok) return NextResponse.json({ error: "rate limited" }, { status: 429 });
  try {
    const all = await loadTickers();
    const results = all
      .filter((t) => t.ticker.startsWith(q) || t.title.toUpperCase().includes(q))
      .sort((a, b) => (a.ticker === q ? -1 : b.ticker === q ? 1 : a.ticker.length - b.ticker.length))
      .slice(0, 12)
      .map((t) => ({ ticker: t.ticker, title: t.title, cik: t.cik }));
    return NextResponse.json({ results, source: "https://www.sec.gov/files/company_tickers.json" });
  } catch {
    const results = REAL_COMPANIES.filter((c) => c.ticker.startsWith(q) || c.name.toUpperCase().includes(q)).map((c) => ({ ticker: c.ticker, title: c.name, cik: c.cik }));
    return NextResponse.json({ results, source: "offline fallback list", offline: true });
  }
}
