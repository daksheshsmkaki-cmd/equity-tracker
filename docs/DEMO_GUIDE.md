# Demo guide

Live: https://daksheshsmkaki-cmd.github.io/equity-tracker/ — the app opens directly into the demo workspace; no sign-in. **Reset:** ⌘K → "Reset demonstration workspace".

## A. Interactive financial model (≈ 40 s)
1. Overview → **Open sample model** (Master_Demonstration_Model.xlsx, fictional company).
2. **Workbook viewer**: 16 sheets, formula bar, blue inputs / green cross-sheet links, named ranges.
3. **Assumptions → Controls**: drag *Same-facility visit growth FY2026E* (Assumptions!F10) to 0%. The price target drops from $66.12 to $54.35 (recalculated: 1,159 formulas in ~2 ms). Try WACC or exit multiple.
4. **Scenarios**: bear $37.90 / base $66.12 / bull $82.83 from the workbook's own case selector; valuation bridge.
5. **Sensitivity**: WACC × terminal growth grid (each cell a full recalculation).
6. Claude panel → *"What happens to my price target if revenue growth slows by 300 bps and EBITDA margins decline by 150 bps?"* → proposal card → Approve.
7. **History & export** → *Export modified workbook*. Open it in Excel: formulas intact, inputs changed.

## B. Historical replay (≈ 30 s)
1. **Historical Replay** (HCA, SEC data). Read the baseline thesis.
2. Advance to Q1, Q2 (labour pillar achieved), Q3 2024: derived EBITDA margin 18.66% vs 20.00% → rule TRUE, alert, suggested revision. Approve it.
3. Advance to the FY2024 10-K: holding period within 30 days → exit review alert. Price rules stay UNKNOWN (no licensed prices).

## C. Research terminal (≈ 20 s)
HCA → Financial statements (click a value to see its 10-K accession) → Price chart on SYN.MHP (1Y default, compare with SYN.IDX, export XLSX) → Comparables → Chart Builder.

## 60–90 second recording script
1. (0–8 s) "This is Equity Tracker, a research workstation I built. It opens straight into the workspace." Show overview: coverage, alerts, catalysts.
2. (8–20 s) Open HCA → financial statements from SEC filings; click revenue to show the filing. Open the 1-year price chart on the sample company.
3. (20–35 s) Open the Master model. "This is a real Excel model with 1,159 formulas." Drag revenue growth; "the price target recalculates from the workbook's own formulas."
4. (35–48 s) Ask Claude the 300 bps question; show the proposed cell edits and approve.
5. (48–55 s) Export the modified workbook; open it in Excel to show the formulas are preserved.
6. (55–75 s) Historical replay: advance to Q3 2024; the EBITDA-margin rule breaches; open the alert.
7. (75–90 s) "Every number is sourced or labelled synthetic, assumptions are monitored against filings, and nothing is ever traded."
