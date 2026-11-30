import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { companyFactsUrl, normalizeCompanyFacts, recentFilings, secFetchJson, submissionsUrl, tickerToCik, type CompanyFacts, type Submissions } from "@/lib/data-providers/sec";
import { clientKey, rateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

const TICKER_RE = /^[A-Z][A-Z0-9.\-]{0,9}$/;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ticker = (url.searchParams.get("ticker") ?? "").toUpperCase();
  const live = url.searchParams.get("live") === "1";
  if (!TICKER_RE.test(ticker)) return NextResponse.json({ error: "Invalid ticker" }, { status: 400 });
  if (!rateLimit(`sec-fin:${clientKey(req)}`, 30, 60_000).ok) return NextResponse.json({ error: "rate limited" }, { status: 429 });

  // 1) Bundled snapshot (retrieved from SEC EDGAR by scripts/build-historical-fixtures.ts)
  if (!live) {
    try {
      const p = path.join(process.cwd(), "fixtures/historical", `sec_snapshot_${ticker}.json`);
      const snap = JSON.parse(await fs.readFile(p, "utf8"));
      return NextResponse.json({ ...snap, basis: "sec", mode: "snapshot", sourceUrl: snap.source }, { headers: { "Cache-Control": "public, max-age=3600" } });
    } catch {
      /* fall through to live */
    }
  }
  // 2) Live SEC EDGAR (server-side, rate limited, cached)
  try {
    const t = await tickerToCik(ticker);
    if (!t) return NextResponse.json({ error: `Ticker ${ticker} not found in SEC company_tickers.json` }, { status: 404 });
    const [facts, sub] = await Promise.all([secFetchJson<CompanyFacts>(companyFactsUrl(t.cik)), secFetchJson<Submissions>(submissionsUrl(t.cik))]);
    const since = new Date(Date.now() - 7 * 365 * 86400000).toISOString().slice(0, 10);
    const obs = normalizeCompanyFacts(facts).filter((o) => o.end >= since);
    return NextResponse.json({
      ticker,
      cik: t.cik,
      name: sub.name,
      sic: sub.sicDescription,
      fiscalYearEnd: sub.fiscalYearEnd,
      retrievedAt: new Date().toISOString().slice(0, 10),
      basis: "sec",
      mode: "live",
      sourceUrl: companyFactsUrl(t.cik),
      filings: recentFilings(sub, ["10-K", "10-Q"]).slice(0, 30).map((f) => ({ accn: f.accn, form: f.form, filed: f.filed, reportDate: f.reportDate, url: f.url, doc: f.primaryDocUrl })),
      observations: obs.map((o) => ({ m: o.metric, c: o.concept, u: o.unit, s: o.start, e: o.end, p: o.periodType, fy: o.fy, fp: o.fp, v: o.value, f: o.form, d: o.filed, a: o.accn })),
    });
  } catch (e) {
    return NextResponse.json({ error: "SEC EDGAR is unavailable from this server", detail: e instanceof Error ? e.message : undefined }, { status: 502 });
  }
}
