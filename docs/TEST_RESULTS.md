# Test results

Recorded on 2026-11-29 (macOS, Node 26.13, Chromium headless shell 159).

| Check | Command | Result |
|---|---|---|
| Lint | `npm run lint` | 0 errors, 4 warnings (React hook dependency hints) |
| Typecheck | `npm run typecheck` | pass |
| Unit + integration | `npm test` | **84 passed, 1 skipped** (8 files) |
| Live Claude | `npm run test:claude-live` | **skipped — no ANTHROPIC_API_KEY available** |
| Browser (Playwright) | `npx playwright test` | **7 passed** |
| Production build | `npm run build` | pass (26 routes) |
| Docker image | `docker build .` | **not run — Docker unavailable** |

## Coverage by area
- **Formula engine (10):** precedence, references, names, errors, lookups, conditional aggregation, NPV/IRR/PMT/XIRR/XNPV against known values, `_xlfn` handling, shared-formula shifting, external refs, number formats.
- **Workbooks (18):** sample workbook inspection; recalculation matching an independent JS model exactly; balance sheet = 0 and cash reconciles in every scenario; cross-sheet propagation; formula cells protected; assumption/output detection; dependency chain; export → reopen with our reader **and** ExcelJS (formulas, fonts, names, `fullCalcOnLoad`, byte-identical styles, original unchanged); other five sample models; add-in/unsupported detection; circular references; encrypted/non-xlsx rejection; macros/external links; zip bomb; shared formulas.
- **Financial engine (11):** growth, CAGR, margins, bps, WACC/CAPM, FCFF, DCF both methods + validation, bridge, sensitivity, sequential bridge, statistics, returns, fiscal labels, YTD→quarter, LTM, as-of, XBRL dedupe/restatement.
- **Monitoring (19):** three-valued logic, bps variance, missing/stale → unknown, no look-ahead, restatements, consecutive periods, AND/OR, period change, dates, price freshness, malformed/executable rules rejected, dedupe keys, HCA replay (as-of visibility, Q3 breach once, labour achieved, holding alerts, price unknown, approved revisions preserving originals).
- **Database (4, PGlite):** all tables created; RLS isolates workspaces (read and write); thesis baseline immutable; alert dedupe and as-of observation query.
- **Claude (13):** strict schemas for 22 tools; unknown tools/extra fields rejected; scenario simulation via real formulas without mutation; pending proposals; formula cells refused; private workbook authorisation; valuation validation; untrusted wrapping; demo analyst mapping a bps request to edits; client-supplied tools/system ignored; injection detection; rate limit + budget; error mapping; unconfigured route.
- **Workers & reports (8):** filing diff; XBRL extraction without fabrication; monitor baseline + idempotent alerts with mocked SEC; synthetic alerts + dedupe; worker recalculation and patched workbook; native-model XLSX equals engine DCF; holdings review and postmortem.
- **E2E (7):** demo opens; SEC statements + CSV export; 1Y chart + XLSX export; model edit → recalculation → scenarios → sensitivity → modified workbook verified with formulas; Claude demo proposal approval; thesis creation + rule + holding alerts; replay margin breach + revision approval + holding alert; holdings review export + reset.
