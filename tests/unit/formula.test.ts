import { describe, expect, it } from "vitest";
import { parseFormula } from "@/lib/workbook-engine/formula/parser";
import { shiftFormula, tokenize } from "@/lib/workbook-engine/formula/tokenizer";
import { evaluate, type EvalContext } from "@/lib/workbook-engine/formula/evaluator";
import { isError, type Scalar } from "@/lib/workbook-engine/formula/types";
import { formatValue } from "@/lib/workbook-engine/format";

function ctx(cells: Record<string, Scalar>, names: Record<string, string> = {}): EvalContext {
  const get = (s: string, r: number, c: number) => cells[`${s}!${String.fromCharCode(64 + c)}${r}`] ?? null;
  return {
    currentSheet: "S",
    currentRow: 1,
    currentCol: 1,
    getCell: get,
    getRange: (s, t, l, b, r) => Array.from({ length: b - t + 1 }, (_, i) => Array.from({ length: r - l + 1 }, (_, j) => get(s, t + i, l + j))),
    resolveName: (n) => (names[n] ? parseFormula(names[n]) : null),
    boundRange: (_s, b, r) => ({ bottom: Math.min(b, 20), right: Math.min(r, 10) }),
    hasSheet: (s) => s === "S" || s === "Other Sheet",
  };
}

const ev = (f: string, cells: Record<string, Scalar> = {}, names: Record<string, string> = {}) => {
  const v = evaluate(parseFormula(f), ctx(cells, names));
  return typeof v === "object" && v !== null && "kind" in v ? v.rows[0][0] : v;
};

describe("formula parser and evaluator", () => {
  it("respects Excel operator precedence", () => {
    expect(ev("=1+2*3")).toBe(7);
    expect(ev("=-2^2")).toBe(4); // unary minus binds tighter than ^ in Excel
    expect(ev("=2^3^2")).toBe(64); // left associative
    expect(ev("=10%")).toBeCloseTo(0.1);
    expect(ev('="a"&1+1')).toBe("a2");
    expect(ev("=1+1=2")).toBe(true);
  });

  it("evaluates references, ranges, cross-sheet refs and names", () => {
    const cells = { "S!A1": 10, "S!A2": 20, "S!A3": 30, "Other Sheet!B2": 5 };
    expect(ev("=SUM(A1:A3)", cells)).toBe(60);
    expect(ev("='Other Sheet'!B2*2", cells)).toBe(10);
    expect(ev("=AVERAGE($A$1:A3)", cells)).toBe(20);
    expect(ev("=Rate*100", cells, { Rate: "S!$A$1" })).toBe(1000);
    expect(isError(ev("=Missing+1", cells))).toBe(true);
  });

  it("propagates errors and supports IFERROR", () => {
    expect((ev("=1/0") as any).code).toBe("#DIV/0!");
    expect(ev("=IFERROR(1/0,99)")).toBe(99);
    expect((ev("=NA()") as any).code).toBe("#N/A");
    expect(ev("=IF(TRUE,1,1/0)")).toBe(1); // lazy branch
  });

  it("supports lookup functions", () => {
    const cells = { "S!A1": "a", "S!A2": "b", "S!A3": "c", "S!B1": 1, "S!B2": 2, "S!B3": 3 };
    expect(ev('=MATCH("b",A1:A3,0)', cells)).toBe(2);
    expect(ev('=INDEX(B1:B3,MATCH("c",A1:A3,0))', cells)).toBe(3);
    expect(ev('=VLOOKUP("b",A1:B3,2,FALSE)', cells)).toBe(2);
    expect(ev('=XLOOKUP("a",A1:A3,B1:B3)', cells)).toBe(1);
    expect(ev("=CHOOSE(2,10,20,30)")).toBe(20);
  });

  it("supports conditional aggregation", () => {
    const cells = { "S!A1": "x", "S!A2": "y", "S!A3": "x", "S!B1": 1, "S!B2": 2, "S!B3": 4 };
    expect(ev('=SUMIF(A1:A3,"x",B1:B3)', cells)).toBe(5);
    expect(ev('=SUMIFS(B1:B3,A1:A3,"x",B1:B3,">1")', cells)).toBe(4);
    expect(ev('=COUNTIF(B1:B3,">=2")', cells)).toBe(2);
    expect(ev("=SUMPRODUCT(B1:B3,B1:B3)", cells)).toBe(21);
  });

  it("computes financial functions against known values", () => {
    const cells = { "S!A1": -1000, "S!A2": 300, "S!A3": 400, "S!A4": 500 };
    // NPV(10%, 300, 400, 500) = 300/1.1 + 400/1.21 + 500/1.331
    expect(ev("=NPV(0.1,A2:A4)", cells) as number).toBeCloseTo(978.9631855747, 6);
    expect(ev("=IRR(A1:A4)", cells) as number).toBeCloseTo(0.0889633947, 8);
    expect(ev("=PMT(0.05/12,360,-200000)") as number).toBeCloseTo(1073.643246, 5);
    // XNPV/XIRR with dates 2024-01-01 (45292), 2025-01-01 (45658)
    const d = { "S!A1": -100, "S!A2": 110, "S!B1": 45292, "S!B2": 45658 };
    expect(ev("=XIRR(A1:A2,B1:B2)", d) as number).toBeCloseTo(0.0995, 3);
    expect(ev("=XNPV(0.1,A1:A2,B1:B2)", d) as number).toBeCloseTo(-0.0261, 3);
  });

  it("strips _xlfn prefixes and flags unknown functions as #NAME?", () => {
    expect(ev("=_xlfn.IFS(FALSE,1,TRUE,2)")).toBe(2);
    expect((ev('=BDP("AAPL US Equity","PX_LAST")') as any).code).toBe("#NAME?");
  });

  it("shifts relative references for shared formulas and keeps absolute ones", () => {
    expect(shiftFormula("B2*(1+$C$1)+Sheet2!D2", 1, 1)).toBe("C3*(1+$C$1)+Sheet2!E3");
    expect(shiftFormula("SUM(A$1:A3)", 2, 0)).toBe("SUM(A$1:A5)");
    expect(shiftFormula("'My Sheet'!A1", 0, 2)).toBe("'My Sheet'!C1");
  });

  it("tokenizes external references", () => {
    const t = tokenize("=[1]Prices!A1+1");
    expect(t[0].ref?.external).toBe("1");
  });
});

describe("number formats", () => {
  it("renders banking formats", () => {
    expect(formatValue(-1234.56, '#,##0.0_);(#,##0.0);"–"_)')).toBe("(1,234.6)");
    expect(formatValue(1234.56, '#,##0.0_);(#,##0.0);"–"_)')).toBe("1,234.6 ");
    expect(formatValue(0, '#,##0.0_);(#,##0.0);"–"_)')).toBe("–");
    expect(formatValue(0.0525, "0.0%")).toBe("5.3%");
    expect(formatValue(10.5, '0.0"x"')).toBe("10.5x");
    expect(formatValue(52, "$#,##0.00")).toBe("$52.00");
    expect(formatValue(45658, "m/d/yyyy")).toBe("1/1/2025");
  });
});
