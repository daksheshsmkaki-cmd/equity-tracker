/**
 * Configurable market-data adapters (server-side). No provider is bundled or scraped; when no licensed
 * provider key is configured, real-ticker prices are reported as unavailable rather than fabricated.
 * Provider terms differ (redistribution, delay, history length) — check them before enabling one.
 */
export interface ProviderBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  adjClose: number;
  volume: number;
  dividend: number;
}

export interface ProviderSeries {
  ticker: string;
  bars: ProviderBar[];
  provider: string;
  currency: string;
  adjustment: string;
  delay: string;
  basis: "provider";
  asOf: string | null;
}

const ALLOWED = new Set(["www.alphavantage.co", "financialmodelingprep.com", "finnhub.io"]);

async function getJson(url: string) {
  const u = new URL(url);
  if (!ALLOWED.has(u.hostname)) throw new Error("blocked host");
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`provider ${r.status}`);
  return r.json();
}

export async function fetchDailyBars(provider: string, apiKey: string, ticker: string): Promise<ProviderSeries> {
  const t = encodeURIComponent(ticker);
  if (provider === "alphavantage") {
    const j = await getJson(`https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&outputsize=full&symbol=${t}&apikey=${encodeURIComponent(apiKey)}`);
    const series = j["Time Series (Daily)"];
    if (!series) throw new Error(j.Note || j.Information || "No data");
    const bars = Object.entries(series as Record<string, Record<string, string>>)
      .map(([d, v]) => ({ time: d, open: +v["1. open"], high: +v["2. high"], low: +v["3. low"], close: +v["4. close"], adjClose: +v["4. close"], volume: +v["5. volume"], dividend: 0 }))
      .sort((a, b) => a.time.localeCompare(b.time));
    return { ticker, bars, provider: "Alpha Vantage (TIME_SERIES_DAILY)", currency: "USD", adjustment: "Unadjusted daily OHLCV", delay: "End-of-day", basis: "provider", asOf: bars.at(-1)?.time ?? null };
  }
  if (provider === "fmp") {
    const j = await getJson(`https://financialmodelingprep.com/stable/historical-price-eod/full?symbol=${t}&apikey=${encodeURIComponent(apiKey)}`);
    const arr = Array.isArray(j) ? j : j.historical ?? [];
    const bars = arr
      .map((v: any) => ({ time: v.date, open: v.open, high: v.high, low: v.low, close: v.close, adjClose: v.adjClose ?? v.close, volume: v.volume, dividend: 0 }))
      .sort((a: ProviderBar, b: ProviderBar) => a.time.localeCompare(b.time));
    return { ticker, bars, provider: "Financial Modeling Prep (EOD)", currency: "USD", adjustment: "Close unadjusted; adjClose split/dividend-adjusted where provided", delay: "End-of-day", basis: "provider", asOf: bars.at(-1)?.time ?? null };
  }
  if (provider === "finnhub") {
    const to = Math.floor(Date.now() / 1000);
    const from = to - 5 * 365 * 86400;
    const j = await getJson(`https://finnhub.io/api/v1/stock/candle?symbol=${t}&resolution=D&from=${from}&to=${to}&token=${encodeURIComponent(apiKey)}`);
    if (j.s !== "ok") throw new Error("No data (candles may require a paid Finnhub plan)");
    const bars = (j.t as number[]).map((ts, i) => ({ time: new Date(ts * 1000).toISOString().slice(0, 10), open: j.o[i], high: j.h[i], low: j.l[i], close: j.c[i], adjClose: j.c[i], volume: j.v[i], dividend: 0 }));
    return { ticker, bars, provider: "Finnhub (daily candles)", currency: "USD", adjustment: "As provided by Finnhub", delay: "Provider-dependent", basis: "provider", asOf: bars.at(-1)?.time ?? null };
  }
  throw new Error("Unknown provider");
}
