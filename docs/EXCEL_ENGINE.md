# Excel engine

## Reading
- XLSX (Office Open XML) only. Encrypted, legacy `.xls` and non-zip files are rejected with a clear message.
- Safety: ≤ 25 MB file, ≤ 250 MB uncompressed, ≤ 5,000 package entries, compression ratio ≤ 120×, no `..` paths, XML DOCTYPE rejected (prevents entity expansion), ≤ 750,000 cells.
- Parsed: sheets (incl. hidden/very hidden), cell values, formulas (shared formulas expanded by relative-reference translation), array-formula anchors, data-table cells, named ranges (global and sheet-scoped), styles (number formats, font colour, bold, fills, borders), column widths, frozen panes, merges, calcPr.

## Calculation
- Tokenizer → Pratt parser → AST. Excel precedence (unary minus binds tighter than `^`; `^` is left-associative), `%` postfix, `&`, comparisons with Excel's type ordering, array constants, `_xlfn.` prefixes stripped.
- References: A1, absolute/relative, ranges, whole rows/columns (bounded to the used range), quoted sheet names, sheet-scoped names. External `[n]` references evaluate to `#REF!` and are never fetched.
- Errors propagate (`#DIV/0!`, `#N/A`, `#NAME?`, `#NUM!`, `#REF!`, `#VALUE!`); circular references produce `#CIRC!` without hanging.
- Unsupported or add-in functions (BDP/BDH, CIQ*, FDS, dynamic arrays) keep the cached value, are flagged "unsupported" in the viewer, and are listed in the compatibility report.
- Full recalculation in topological order on every change.

## Export (round trip)
- **Modified original workbook:** only the edited input `<c>` elements change (values written, formulas never replaced), cached values of formula cells are refreshed so previewers show current numbers, and `calcPr fullCalcOnLoad="1"` makes Excel recalculate on open. Styles, names, charts, tables, drawings, comments and column widths are untouched bytes from the original package (tested: `xl/styles.xml` is byte-identical).
- **Scenario analysis workbook:** a new workbook with mapped assumptions (input formatting), outputs per scenario, change-vs-original formulas and a sources sheet.
- The original upload is stored unchanged (SHA-256 shown in the UI).

## Server-side worker
`workers/workbook-calculation` exposes the same engine over HTTP (`POST /recalc`, secret header, 36 MB body limit, 20 s timeout, one job per process). Docker Compose runs it read-only with tmpfs, memory/CPU/PID limits and an internal network. LibreOffice-based recalculation is **not** implemented.
