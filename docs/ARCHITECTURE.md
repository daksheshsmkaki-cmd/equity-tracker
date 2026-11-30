# Architecture

## Layers

| Layer | Location | Runs in | Notes |
|---|---|---|---|
| UI | `app/`, `features/`, `components/` | Browser | Client components; Zustand stores for workspace data (`lib/store/workspace.ts`) and ephemeral context (`lib/store/context.ts`). |
| Workbook engine | `lib/workbook-engine` | Browser + Node | Reader (JSZip + fast-xml-parser), formula tokenizer/parser/evaluator, dependency graph (`engine.ts`), assumption/output detection (`analysis.ts`), package-patching export (`export.ts`). |
| Financial engine | `lib/financial-engine` | Browser + Node | Pure functions: growth, CAGR, WACC, FCFF, DCF (perpetuity + exit multiple), reverse DCF, bridges, statistics, sensitivity grids, sequential attribution, fiscal-period normalisation, native-model XLSX export. |
| Rule engine | `lib/rule-engine` | Browser + Node | Zod-validated condition trees; three-valued evaluation; as-of visibility; dedupe keys. |
| Monitoring | `lib/monitoring`, `workers/disclosure-monitor` | Browser (demo) / Node (scheduled) | Same `runMonitoring` pass in both. Worker adds SEC filing discovery, XBRL extraction, lease and idempotency. |
| Data providers | `lib/data-providers` | Node (server routes) | SEC EDGAR (rate-limited, cached, retried, host-allowlisted); optional market-data adapters. |
| Claude | `lib/claude`, `app/api/claude` | Server + browser | Server holds the key, system prompt and tool list; the browser executes validated tool calls against local engines (so workbook bytes never leave the browser) and loops up to 8 turns. |
| Persistence | `lib/persistence`, `supabase/` | Browser + Postgres | Demo: browser localStorage + IndexedDB. Private: Supabase tables with RLS and a private Storage bucket. |

## Data flow: model edit

1. Upload → `storeUpload` hashes and stores the original bytes in IndexedDB (immutable).
2. `readWorkbook` builds a `WorkbookModel` and compatibility report.
3. `WorkbookEngine` parses formulas, builds precedent/dependent maps and a topological order.
4. Analyst edits become **overrides** on input cells; `recalc()` evaluates every formula in topological order (~1–3 ms for the 1,159-formula sample).
5. Export: `patchWorkbook` opens a copy of the original package, rewrites only the edited `<c>` elements and cached formula values, sets `fullCalcOnLoad`, and leaves every other part untouched.

## Data flow: monitoring

Observations (SEC XBRL or analyst-entered) + approved forecasts + rules → `runMonitoring(asOf)` → evaluations (true / false / unknown) → alerts with stable dedupe keys. Forecast changes only happen through `reviseForecast` (logged); actual observations update freely.

## Why our own formula engine

Libraries that read workbooks (SheetJS, ExcelJS) don't recalculate them. HyperFormula does, but its GPL/commercial licence was a poor fit here. A custom engine keeps the licence simple and makes dependency tracing native. It is also verified against an independent JavaScript implementation of the sample model (exact match across bear, base and bull cases). The trade-off is narrower function coverage, which is reported per workbook.
