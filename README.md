# Equity Tracker

An institutional-style equity research workspace for financial analysis, interactive Excel modeling, investment thesis monitoring and Claude-assisted research.

Independent personal project by Dakshesh Kaki, inspired by research work at the Gator Student Investment Fund (GSIF). Not an official GSIF or University of Florida product.

**Live demo:** https://daksheshsmkaki-cmd.github.io/equity-tracker/ (GitHub Pages, static build — see below)

![Research overview](docs/screenshots/01-research-overview.png)

## The research problem

Equity research is split across tools. Data comes from Bloomberg or Capital IQ, the model lives in Excel, the thesis lives in a separate document, and monitoring happens by rereading filings each quarter. Assumptions drift away from the model, and contradictory evidence is easy to miss.

Equity Tracker connects those pieces. You can:
- upload an Excel model and see how it works,
- change its assumptions and recalculate its own formulas,
- export the edited workbook with its formulas intact,
- write a thesis whose pillars link to model cells,
- monitor reported results against the approved forecasts automatically.

## What is implemented

| Area | What works |
|---|---|
| **Model Laboratory** | XLSX import with a compatibility report (macros, external links, Bloomberg/CIQ add-ins, unsupported functions, iterative calculation, zip bombs); a virtualized spreadsheet viewer with formula bar, named ranges and search; assumption detection with analyst-confirmed mapping (historical actuals are protected); sliders that **recalculate the workbook's own formulas**; undo/redo; dependency chains to the price target; bear/base/bull and custom scenarios with a sequential valuation bridge; 1- and 2-variable sensitivity grids; export of the **modified original workbook** (only input cells change, so formulas, styles, names and charts are kept) or a new scenario-analysis workbook. |
| **Formula engine** | Our own tokenizer, parser, dependency graph and evaluator (`lib/workbook-engine`). Covers about 90 functions, including SUM/SUMIFS/INDEX/MATCH/VLOOKUP/XLOOKUP, NPV/IRR/XNPV/XIRR, CHOOSE and OFFSET. Expands shared formulas and detects circular references. See [docs/EXCEL_COMPATIBILITY.md](docs/EXCEL_COMPATIBILITY.md). |
| **Research Terminal** | SEC EDGAR financial statements (annual, quarterly and LTM; YoY, QoQ and common-size views; as-of dates that account for restatements), each value linked to its filing; price charts (line or candle, log, % return, indexed, moving averages, drawdown, benchmark comparison, event markers, PNG/CSV/XLSX export); comparable companies with required peer rationale, outlier exclusion, weighting and a football field; a chart builder with terminal and presentation themes; coverage universe; source library; analyst calculator and data transformer. |
| **Thesis Monitor** | Thesis builder with an immutable approved baseline and version history; assumption monitor (original vs current forecast vs actual); a visual rule builder using three-valued logic (true / false / unknown) with a tester; earnings reviews; catalysts tracked in three separate stages; holding-period monitor; alert centre with deduplication and snoozing; holdings-review and postmortem drafts (Markdown, HTML, print-to-PDF, XLSX). |
| **Historical replay** | HCA Healthcare 2024: real SEC XBRL values as originally filed, with no look-ahead. The thesis, forecasts and rules are illustrative and labelled as such. |
| **Claude** | Official Anthropic SDK (`claude-opus-5-5`, overridable). Provides 22 strictly validated tools that call deterministic engines. Edits Claude proposes require your approval. Also includes privacy toggles, document wrapping against prompt injection, rate limits and a daily token budget. Without a key, the panel uses **clearly labelled deterministic templates** filled by the same tools. |
| **Infrastructure** | Supabase migrations (35 tables plus a private storage bucket, with row-level security); a scheduled SEC disclosure monitor (`/api/cron/monitor` or CLI); a containerised workbook recalculation worker; Docker; CI. |

## Quick start

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. The public demo opens directly in a preconfigured workspace with no sign-in. Copy `.env.example` to `.env.local` to enable integrations. To see what is configured, run:

```bash
npm run check:env
```

The 90-second demo walkthrough is in [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md).

## Data sources and labelling

- **Real companies (HCA, UHS, THC, CYH, or any ticker added from SEC):** financial statements from SEC EDGAR XBRL. Bundled snapshots are in `fixtures/historical`; other tickers are fetched live on the server.
- **Fictional companies (tickers `SYN.*`):** all data is **synthetic**, including prices, statements and KPIs, and is labelled that way throughout the interface.
- **Real-company prices:** never fabricated. Configure a licensed provider (Alpha Vantage, FMP or Finnhub) or upload a CSV.

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

## Architecture

Next.js 15 (App Router, strict TypeScript), Tailwind, Zustand, lightweight-charts, Recharts, ExcelJS, JSZip, Zod, the Anthropic SDK, and Supabase (Postgres, Auth, Storage). The calculation engines are plain TypeScript and are tested without a browser or database. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```
app/                 routes (pages + API: claude, sec, market, cron, workbook recalc)
features/            UI by domain (workbooks, financials, markets, charts, comparables, thesis, claude)
lib/workbook-engine  XLSX reader, formula parser/evaluator, dependency graph, assumption detection, round-trip export
lib/financial-engine DCF, WACC, bridges, sensitivity, statistics, fiscal-period normalisation
lib/rule-engine      three-valued investment logic
lib/data-providers   SEC EDGAR + market data adapters
lib/claude           tool schemas, executor, server route, demo fallback
workers/             disclosure monitor, workbook calculation worker
supabase/            migrations + seed
fixtures/            sample models, synthetic and verified historical datasets
scripts/             fixture / model generators, screenshots
tests/               unit, integration (PGlite, mocked SEC), e2e (Playwright)
```

## Testing

```bash
npm run verify
```

`npm run verify` runs lint, typecheck, unit/integration tests and the production build. Run the browser tests with `npx playwright test`. Actual results are recorded in [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).

## Deployment

**GitHub Pages (live demo).** `.github/workflows/pages.yml` runs `npm run build:pages` on every push to `main` and publishes a static export. Server routes don't run on Pages, so on that site: SEC statements come from the bundled snapshots (HCA, UHS, THC, CYH), the Claude panel uses its labelled deterministic demo, there is no live SEC search or market-data proxy, and the private workspace / scheduled monitor are unavailable. Everything else — model lab, recalculation, exports, theses, rules, replay — runs fully in the browser.


See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The web app is designed for Vercel, the database for Supabase, and the workbook worker for any container host. **This project has not been deployed;** the instructions there are the exact steps.

## Security

Secrets stay on the server. Workbooks are parsed in the browser, never execute macros, and never fetch external links. Uploads have size, compression-ratio and DOCTYPE checks. SEC and market-data requests only go to allowlisted hosts. Row-level security isolates workspaces. Equity Tracker never executes trades. See [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) for what is not covered.

---
Equity Tracker · Developed by Dakshesh Kaki
