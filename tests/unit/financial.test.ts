import { describe, expect, it } from "vitest";
import * as fe from "@/lib/financial-engine";
import { asOfValue, fiscalLabel, ltm, ytdToQuarters } from "@/lib/financial-engine/periods";
import { buildStatement, normalizeCompanyFacts, type CompanyFacts } from "@/lib/data-providers/sec";

describe("financial engine", () => {
  it("growth, CAGR, margins and bps", () => {
    expect(fe.growth(110, 100)).toBeCloseTo(0.1);
    expect(fe.cagr(100, 161.051, 5)).toBeCloseTo(0.1, 6);
    expect(fe.margin(20, 100)).toBe(0.2);
    expect(fe.bpsChange(0.2, 0.185)).toBeCloseTo(-150);
    expect(fe.growth(null, 100)).toBeNull();
    expect(fe.margin(5, 0)).toBeNull();
  });

  it("WACC and CAPM", () => {
    expect(fe.capm(0.04, 1.2, 0.05)).toBeCloseTo(0.1);
    expect(fe.wacc({ equityValue: 600, debtValue: 400, costOfEquity: 0.1, preTaxCostOfDebt: 0.06, taxRate: 0.25 })!).toBeCloseTo(0.6 * 0.1 + 0.4 * 0.06 * 0.75);
  });

  it("FCFF", () => {
    expect(fe.fcff({ ebit: 100, taxRate: 0.25, dAndA: 20, capex: 30, changeInNwc: 5 })).toBe(60);
  });

  it("DCF with perpetuity and exit multiple, and validation", () => {
    const r = fe.dcf({ fcff: [100, 110, 121], wacc: 0.1, method: "perpetuity", terminalGrowth: 0.02, netDebt: 200, dilutedShares: 10 });
    const pv = 100 / 1.1 + 110 / 1.21 + 121 / 1.331;
    const tv = (121 * 1.02) / 0.08;
    expect(r.sumPvFcff).toBeCloseTo(pv, 9);
    expect(r.terminalValue).toBeCloseTo(tv, 9);
    expect(r.enterpriseValue).toBeCloseTo(pv + tv / 1.331, 9);
    expect(r.perShare).toBeCloseTo((pv + tv / 1.331 - 200) / 10, 9);
    const x = fe.dcf({ fcff: [100, 110, 121], wacc: 0.1, method: "exit_multiple", exitMultiple: 8, terminalEbitda: 150, netDebt: 0, dilutedShares: 1 });
    expect(x.terminalValue).toBe(1200);
    expect(() => fe.dcf({ fcff: [1], wacc: 0.02, method: "perpetuity", terminalGrowth: 0.03, netDebt: 0, dilutedShares: 1 })).toThrow(/WACC must exceed terminal growth/);
  });

  it("enterprise-to-equity bridge and price target upside", () => {
    const b = fe.enterpriseToEquity({ enterpriseValue: 1000, cash: 50, totalDebt: 300, minorityInterest: 20, dilutedShares: 10 });
    expect(b.netDebt).toBe(270);
    expect(b.perShare).toBe(73);
    expect(fe.impliedUpside(120, 100)).toBeCloseTo(0.2);
  });

  it("sensitivity grid and sequential bridge with residual disclosure", () => {
    const g = fe.sensitivityGrid(fe.steps(0.09, 0.01, 3), fe.steps(0.02, 0.005, 3), (w, gr) => 100 / (w - gr), { row: 0.09, col: 0.02 });
    expect(g.base).toBeCloseTo(100 / 0.07);
    expect(g.cells[0][2]).toBeCloseTo(100 / (0.08 - 0.025));
    const bridge = fe.sequentialBridge(
      [
        { id: "a", label: "a", from: 1, to: 2 },
        { id: "b", label: "b", from: 1, to: 3 },
      ],
      (applied) => (applied.a ?? 1) * (applied.b ?? 1),
    );
    expect(bridge.start).toBe(1);
    expect(bridge.end).toBe(6);
    expect(bridge.steps.map((s) => s.delta)).toEqual([1, 4]);
    expect(bridge.residual).toBe(0);
  });

  it("statistics with outlier exclusion and weights", () => {
    const s = fe.stats([8, 9, 10, 11, 40], { excludeOutliers: true });
    expect(s.excluded).toEqual([40]);
    expect(s.median).toBe(9.5);
    expect(fe.stats([10, 20], { weights: [3, 1] }).weightedMean).toBe(12.5);
    expect(fe.stats([null, undefined]).mean).toBeNull();
  });

  it("returns and forecast errors", () => {
    expect(fe.annualizedReturn(0.21, 730)!).toBeCloseTo(0.1, 4);
    expect(fe.totalReturn(100, 110, 2)).toBeCloseTo(0.12);
    expect(fe.forecastError(100, 90).percent).toBeCloseTo(-0.1);
    expect(fe.reverseDcfGrowth(1000, [50, 55, 60], 0.09)).not.toBeNull();
  });
});

describe("fiscal period normalisation", () => {
  it("labels non-December fiscal years", () => {
    expect(fiscalLabel("2024-06-30", 12, 6)).toBe("FY2024");
    expect(fiscalLabel("2024-09-30", 3, 6)).toBe("Q1 FY2025");
    expect(fiscalLabel("2024-03-31", 3, 12)).toBe("Q1 FY2024");
  });

  it("converts cumulative YTD cash flows into quarters and never assumes zero", () => {
    const q = ytdToQuarters([
      { start: "2024-01-01", end: "2024-03-31", value: 100 },
      { start: "2024-01-01", end: "2024-06-30", value: 250 },
      { start: "2024-01-01", end: "2024-12-31", value: 600 },
    ]);
    expect(q.map((x) => x.value)).toEqual([100, 150, null]);
  });

  it("builds LTM only from four contiguous quarters", () => {
    const qs = [
      { end: "2024-03-31", value: 1 },
      { end: "2024-06-30", value: 2 },
      { end: "2024-09-30", value: 3 },
      { end: "2024-12-31", value: 4 },
    ];
    expect(ltm(qs).value).toBe(10);
    expect(ltm(qs.slice(1)).value).toBeNull();
    expect(asOfValue([{ end: "x", filed: "2024-01-01", v: 1 }, { end: "x", filed: "2024-06-01", v: 2 }] as any, "2024-03-01")).toMatchObject({ v: 1 });
  });
});

describe("SEC XBRL normalisation", () => {
  const cf: CompanyFacts = {
    cik: 1,
    entityName: "Test",
    facts: {
      "us-gaap": {
        Revenues: {
          label: "Revenues",
          units: {
            USD: [
              { start: "2023-01-01", end: "2023-12-31", val: 100, accn: "a1", fy: 2023, fp: "FY", form: "10-K", filed: "2024-02-01" },
              { start: "2023-01-01", end: "2023-12-31", val: 100, accn: "a1", fy: 2023, fp: "FY", form: "10-K", filed: "2024-02-01" },
              { start: "2023-01-01", end: "2023-12-31", val: 98, accn: "a2", fy: 2024, fp: "FY", form: "10-K", filed: "2025-02-01" },
              { start: "2024-01-01", end: "2024-03-31", val: 30, accn: "q1", fy: 2024, fp: "Q1", form: "10-Q", filed: "2024-05-01" },
            ],
          },
        },
        NetCashProvidedByUsedInOperatingActivities: {
          label: "CFO",
          units: {
            USD: [
              { start: "2024-01-01", end: "2024-03-31", val: 10, accn: "q1", fy: 2024, fp: "Q1", form: "10-Q", filed: "2024-05-01" },
              { start: "2024-01-01", end: "2024-06-30", val: 25, accn: "q2", fy: 2024, fp: "Q2", form: "10-Q", filed: "2024-08-01" },
            ],
          },
        },
      },
    },
  };

  it("removes duplicate facts, keeps restatements and supports as-of", () => {
    const obs = normalizeCompanyFacts(cf);
    expect(obs.filter((o) => o.metric === "revenue" && o.end === "2023-12-31")).toHaveLength(2);
    const asOf2024 = buildStatement(obs, "income", "annual", { asOfDate: "2024-12-31" });
    expect(asOf2024.rows.find((r) => r.metric.id === "revenue")!.cells[0].value).toBe(100);
    const latest = buildStatement(obs, "income", "annual");
    expect(latest.rows.find((r) => r.metric.id === "revenue")!.cells[0].value).toBe(98);
  });

  it("derives quarter-only cash flows from YTD disclosures and leaves missing data null", () => {
    const obs = normalizeCompanyFacts(cf);
    const q = buildStatement(obs, "cashflow", "quarterly");
    const row = q.rows.find((r) => r.metric.id === "cfo")!;
    const vals = Object.fromEntries(q.periods.map((p, i) => [p.end, row.cells[i]]));
    expect(vals["2024-03-31"].value).toBe(10);
    expect(vals["2024-06-30"].value).toBe(15);
    expect(vals["2024-06-30"].derived).toMatch(/YTD/);
    const capex = q.rows.find((r) => r.metric.id === "capex")!;
    expect(capex.cells.every((c) => c.value === null)).toBe(true);
  });
});
