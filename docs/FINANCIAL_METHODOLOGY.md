# Financial methodology

All calculations are deterministic functions in `lib/financial-engine` (unit-tested). Missing inputs return `null` — never zero.

| Measure | Definition |
|---|---|
| Growth | current / prior − 1 (null if prior is 0 or missing) |
| CAGR | (end / start)^(1/years) − 1, positive values only |
| bps change | (to − from) × 10,000 for rates |
| Margin | numerator / revenue |
| EBITDA (derived) | pretax income + interest expense + D&A. Labelled *derived*; never presented as company-adjusted EBITDA. |
| FCFF | EBIT × (1 − tax) + D&A − capex − ΔNWC |
| Free cash flow (statements) | cash from operations − purchases of PP&E |
| ROIC (comps) | EBIT × (1 − effective tax, bounded 0–40%) / (debt + equity) |
| WACC | E/(D+E)·Ke + D/(D+E)·Kd·(1 − t); Ke by CAPM = rf + β·ERP |
| DCF | End-of-year discounting (mid-year optional in the engine). Perpetuity TV = FCFFₙ(1+g)/(WACC − g) and requires WACC > g; exit TV = EBITDAₙ × multiple. Both TVs discounted from year n. |
| Bridge | Equity = EV − (debt + preferred + minorities − cash − investments); per share ÷ diluted shares |
| Reverse DCF | Perpetuity growth that equates DCF EV to market EV |
| Multiples | Negative denominators are shown as NM |
| Statistics | Mean, median, min, max; optional IQR outlier exclusion (1.5×); optional market-cap weighting |
| Sensitivity | Each grid cell is a full recalculation of the workbook (or engine) with both inputs changed |
| Valuation bridge | Sequential attribution: drivers are applied cumulatively in the listed order. The result depends on that order when drivers interact; the total and residual are shown. |
| Price vs total return | Price return uses close; total return uses dividend-adjusted close (synthetic dividends) or dividends added back (calculator) |
| Forecast error | actual − forecast (absolute) and ÷ \|forecast\| (percent) |

## Fiscal periods
- Quarter labels are derived from the period end and the fiscal year-end month.
- 10-Q cash-flow facts are year-to-date; quarter values are YTD differences (Q2 = 6M − 3M; Q4 = FY − 9M) and marked *derived*. If the earlier YTD value is missing, the quarter is null.
- LTM is the sum of four contiguous discrete quarters; otherwise null.
- As-of: for each period, the most recently filed value on or before the as-of date (restatement aware). The replay uses as-originally-reported values.
- Duplicate facts within the same accession are removed; lower-priority XBRL concepts only fill periods the preferred concept does not cover.

## Sample model (fictional)
Meridian Health Partners: facilities × visits per facility × (outpatient rate + inpatient mix × admission rate) × collection rate → revenue; FTEs × cost per FTE + supplies/other/corporate % of revenue → EBITDA; days-based working capital; interest on beginning balances (no circularity); cash is the cash-flow output and the balance sheet balances by construction. Historical columns are produced by the same logic with historical drivers and rounded; equity is the plug for rounding in reported years.
