# Data sources

## SEC EDGAR (real companies)
- Endpoints: `https://www.sec.gov/files/company_tickers.json`, `https://data.sec.gov/submissions/CIK##########.json`, `https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json`.
- Server-side only, descriptive `User-Agent` from `SEC_USER_AGENT`, ≤ 4 requests/second, 4 attempts with exponential backoff, in-memory cache, host allowlist (SSRF guard).
- Bundled snapshots (`fixtures/historical/sec_snapshot_{HCA,UHS,THC,CYH}.json`) were retrieved on 2026-11-29 by `npm run fetch:historical` and contain 10-K/10-Q facts from 2019 onward, every filing kept so restatements and as-of queries work.
- Values are verbatim XBRL facts. Derived values (ratios, EBITDA, YTD-to-quarter) record their formula.

## HCA historical replay
- `fixtures/historical/financial_observations.json`: 195 observations (reported + derived) for FY2021–FY2024 and Q1 2023–Q4 2024, each with filing date, accession and source URL. Values are **as originally reported** (earliest filing for that period).
- `sources.json`: FY2023 10-K (filed 2024-02-16), Q1–Q3 2024 10-Qs (2024-05-02, 2024-07-29, 2024-10-31), FY2024 10-K (2025-02-14).
- `replay_manifest.json`: illustrative thesis, forecasts, rules, catalysts, valuation multiple and holding period — **analyst assumptions, not facts**.
- Not available in XBRL and therefore left unavailable: same-facility equivalent admissions (creates a diligence question). No HCA prices are bundled; price rules evaluate to UNKNOWN.

## Synthetic data (fictional companies)
- `fixtures/synthetic/*` and `public/data/*`: companies, price history (seeded GBM with a common market factor, quarterly dividends, adjusted close), statements, KPIs, theses, rules, catalysts, earnings events and expected calculations. All tickers start with `SYN.` and every screen labels them SYNTHETIC.
- Regenerate: `npm run generate:models && npm run generate:fixtures`.

## Market data providers (optional)
`MARKET_DATA_PROVIDER` = `alphavantage` | `fmp` | `finnhub` with `MARKET_DATA_API_KEY`. Adapters are in `lib/data-providers/market.ts`; they were not exercised against live keys. Check each provider's redistribution terms. Analysts can upload CSV price histories instead. Bloomberg and Capital IQ are never scraped.

## Forward estimates
No consensus data is included or invented. Comparables use reported LTM/FY values; analysts may enter their own estimates.
