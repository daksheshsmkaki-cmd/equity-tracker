# Product spec (as built)

**Equity Tracker** — equity research & investment monitoring workspace. Creator: Dakshesh Kaki. Independent project; not a GSIF or University of Florida product.

## Systems
1. **Research Terminal** — overview, coverage universe (research status separate from position status), company workspace (overview/profile, KPIs, SEC statements, price chart, comparables, models, thesis, sources & notes), chart builder, source library, analyst utilities.
2. **Model Laboratory** — workbook import + compatibility report, viewer, assumption mapping & controls, scenarios + valuation bridge, sensitivity, dependencies, revision history, Excel export (modified original / scenario workbook), native DCF templates.
3. **Thesis Monitor** — theses with immutable baselines and versions, assumption monitor, rule builder/tester, earnings review, catalysts (event / impact / market recognition), holding periods, alert centre, holdings reviews & postmortems, HCA historical replay.
4. **Claude Analyst** — contextual panel on every page; 22 validated tools; proposals need approval; labelled deterministic fallback without a key.

## Principles
- Every number is reported (with filing), derived (with formula), an analyst assumption, a calculated output, synthetic, or an AI interpretation — and is labelled as such.
- Missing data is unavailable, never zero. Rules return UNKNOWN when data is missing or stale.
- Originals are immutable: uploaded workbooks, approved thesis baselines, original forecasts.
- No trades are executed; reviews are requested instead.

## Out of scope / limitations
See `docs/KNOWN_LIMITATIONS.md`.
