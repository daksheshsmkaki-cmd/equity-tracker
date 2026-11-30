# Claude tool spec

Source of truth: `lib/claude/tools.ts` (Zod schemas → strict JSON Schema). All inputs are re-validated in the browser before execution; outputs are JSON (document text wrapped in `<untrusted_document>`).

| Tool | Input | Output | Engine |
|---|---|---|---|
| get_company_profile | ticker | name, sector, coverage/position status, data basis | workspace + SEC |
| get_financial_statements | ticker, statement, frequency, max_periods? | periods, rows (values + filing per value; null = unavailable) | `buildStatement` |
| get_financial_metric | ticker, metric, frequency | series with source/filed/basis, or diligence question if undisclosed | workspace / SEC |
| get_price_history | ticker, range | start/end/high/low, price vs total return, provider, adjustment | synthetic / provider |
| get_comparable_companies | ticker | peers + analyst rationale + exclusions | workspace |
| search_research_documents | query, ticker? | sources/notes/evidence (untrusted) | workspace |
| get_source_excerpt | source_id | source metadata + excerpts (untrusted) | workspace |
| inspect_workbook | workbook_id | sheets, names, stats, compatibility, headline outputs | workbook engine |
| inspect_workbook_range | workbook_id, sheet, range (≤400 cells) | values + formulas | workbook engine |
| get_cell_formula | workbook_id, cell | formula, value, cached value, precedents, dependents | workbook engine |
| get_model_dependencies | workbook_id, cell, direction, depth? | levels or chain to price target | dependency graph |
| get_model_assumptions | workbook_id | mapped inputs with exact cells, original and current values | mapping |
| compare_scenarios | workbook_id | saved scenarios with edits and outputs | workspace |
| simulate_scenario | workbook_id, edits[{cell,value}] | outputs before/after (no mutation) | workbook engine |
| propose_cell_edits | workbook_id, scenario_name, edits[{cell,value,reasoning,evidence?}] | pending proposal id + recalculated effect | workbook engine |
| calculate_valuation | method, fcff[], wacc, terminal_growth?, exit_multiple?, terminal_ebitda?, net_debt, diluted_shares | DCF result or validation error | financial engine |
| get_investment_thesis | ticker | baseline, current version, position, targets | workspace |
| get_monitored_assumptions | ticker | original/current/actual/variance/status/revisions | monitoring |
| get_catalyst_status | ticker | windows and three-stage status | workspace |
| get_earnings_comparison | ticker, period? | prior year, prior quarter, original/current forecast, actual, variance | workspace |
| propose_forecast_revision | forecast_id, proposed_value, reasoning | pending proposal | workspace |
| generate_research_report | ticker, kind | deterministic data bundle for commentary | aggregation |

**Authorisation rules:** private (uploaded) workbooks require the analyst's sharing toggle; unknown ids are rejected; formula cells cannot be proposed for edit; nothing is applied without analyst approval.
