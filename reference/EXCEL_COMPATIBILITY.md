# Excel compatibility

Only behaviour covered by tests is claimed here.

## Tested function support
Aggregates: SUM, PRODUCT, AVERAGE, MIN, MAX, MEDIAN, STDEV/STDEV.S, LARGE, SMALL, COUNT, COUNTA, COUNTBLANK, COUNTIF(S), SUMIF(S), AVERAGEIF(S), SUMPRODUCT.
Logic: IF, IFS, SWITCH, IFERROR, IFNA, AND, OR, NOT, TRUE, FALSE, CHOOSE.
Lookup/reference: INDEX, MATCH (exact and approximate), VLOOKUP, HLOOKUP, XLOOKUP (basic), ROWS, COLUMNS, ROW, COLUMN, OFFSET (volatile).
Maths: ROUND, ROUNDUP, ROUNDDOWN, INT, MOD, ABS, SIGN, SQRT, POWER, EXP, LN, LOG, LOG10, PI.
Financial: NPV, IRR, XNPV, XIRR, PMT, PV, FV.
Dates/text: DATE, YEAR, MONTH, DAY, EOMONTH, EDATE, YEARFRAC (actual/365 only), TEXT (common formats), CONCAT(ENATE), LEFT, RIGHT, MID, LEN, UPPER, LOWER, TRIM, VALUE, N, ISERROR, ISERR, ISNA, ISNUMBER, ISTEXT, ISBLANK, NA.

## Not supported (detected and reported)
- VBA macros (never executed), external workbook links, data connections / Power Query, pivot-table refresh.
- Bloomberg, Capital IQ, FactSet and Refinitiv add-in formulas (cached values kept).
- Dynamic arrays (FILTER, SORT, UNIQUE, SEQUENCE, LET, LAMBDA, …); legacy CSE array formulas are evaluated for the anchor cell only.
- Iterative calculation / intentional circularity (blocking issue).
- Native What-If data tables (`TABLE()`): cached values only; use the Sensitivity tab.
- INDIRECT, the range operator applied to function results (`A1:INDEX(...)`), intersection operator, structured table references, R1C1.
- Formula editing in the viewer (formula cells are read-only; inputs only).
- Password-protected (encrypted) files.

## Sample models
All six generated workbooks recalculate with 0 formula errors (see `npm run generate:models`).
