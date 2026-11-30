import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diffNewFilings, FileStore, observationsFromFacts, runDisclosureMonitor } from "@/workers/disclosure-monitor/monitor";
import { handleRecalc } from "@/workers/workbook-calculation/handler";
import { nativeModelWorkbook, runNativeModel } from "@/lib/financial-engine/native-model";
import { readWorkbook } from "@/lib/workbook-engine/reader";
import { WorkbookEngine } from "@/lib/workbook-engine/engine";
import { runMonitoring } from "@/lib/monitoring";
import { seedWorkspace } from "@/lib/store/seed";
import { holdingsReviewMarkdown, postmortemMarkdown } from "@/lib/reports/holdings";
import type { CompanyFacts, FilingRef } from "@/lib/data-providers/sec";
import expected from "@/fixtures/synthetic/expected_calculations.json";

const ROOT = path.resolve(import.meta.dirname, "../..");

describe("disclosure monitor", () => {
  const f = (accn: string, form: string, filed: string): FilingRef => ({ accn, form, filed, reportDate: filed, url: "u", primaryDocUrl: "d" });

  it("detects unseen filings only", () => {
    const out = diffNewFilings([f("a", "10-Q", "2024-05-01"), f("b", "4", "2024-05-02"), f("c", "10-K", "2025-02-01")], ["a"]);
    expect(out.map((x) => x.accn)).toEqual(["c"]);
  });

  it("extracts quarterly observations from one accession", () => {
    const facts: CompanyFacts = {
      cik: 1,
      entityName: "T",
      facts: {
        "us-gaap": {
          Revenues: { label: "", units: { USD: [{ start: "2023-01-01", end: "2023-03-31", val: 100, accn: "old", fy: 2023, fp: "Q1", form: "10-Q", filed: "2023-04-30" }, { start: "2024-01-01", end: "2024-03-31", val: 110, accn: "new", fy: 2024, fp: "Q1", form: "10-Q", filed: "2024-04-30" }] } },
          LaborAndRelatedExpense: { label: "", units: { USD: [{ start: "2024-01-01", end: "2024-03-31", val: 44, accn: "new", fy: 2024, fp: "Q1", form: "10-Q", filed: "2024-04-30" }] } },
        },
      },
    };
    const obs = observationsFromFacts(facts, "T", "new");
    expect(obs.find((o) => o.metric === "revenue_growth_yoy")!.value).toBeCloseTo(0.1);
    expect(obs.find((o) => o.metric === "labor_pct_revenue")!.value).toBeCloseTo(0.4);
    expect(obs.some((o) => o.metric === "ebitda_margin_derived")).toBe(false); // missing inputs → not fabricated
  });

  it("baselines on first run, then alerts once per new filing (idempotent) with a mocked SEC", async () => {
    let filings = [{ accessionNumber: "0001", filingDate: "2026-08-01", reportDate: "2026-06-30", form: "10-Q", primaryDocument: "a.htm" }];
    const fetchImpl = (async (url: string) => {
      if (url.includes("submissions"))
        return new Response(JSON.stringify({ cik: "860730", name: "HCA", tickers: ["HCA"], filings: { recent: { accessionNumber: filings.map((x) => x.accessionNumber), filingDate: filings.map((x) => x.filingDate), reportDate: filings.map((x) => x.reportDate), form: filings.map((x) => x.form), primaryDocument: filings.map((x) => x.primaryDocument) } } }));
      return new Response(JSON.stringify({ cik: 860730, entityName: "HCA", facts: { "us-gaap": {} } }));
    }) as typeof fetch;
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "et-")), "state.json");
    const seed = () => {
      const s = seedWorkspace();
      s.coverage = s.coverage.filter((c) => c.ticker === "HCA");
      return s;
    };
    const store = new FileStore(file, seed);
    const r1 = await runDisclosureMonitor(store, { asOf: "2026-11-29", fetchImpl });
    expect(r1.newFilings).toHaveLength(0);
    filings = [...filings, { accessionNumber: "0002", filingDate: "2026-11-01", reportDate: "2026-09-30", form: "8-K", primaryDocument: "b.htm" }];
    const r2 = await runDisclosureMonitor(store, { asOf: "2026-11-29", fetchImpl });
    expect(r2.newFilings.map((x) => x.accn)).toEqual(["0002"]);
    const r3 = await runDisclosureMonitor(store, { asOf: "2026-11-29", fetchImpl });
    expect(r3.newFilings).toHaveLength(0);
    const state = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(state.workspace.alerts.filter((a: { dedupeKey: string }) => a.dedupeKey === "disclosure|0002")).toHaveLength(1);
  });

  it("generates synthetic-workspace alerts once (dedupe) including holding period and catalyst delays", () => {
    const ws = seedWorkspace();
    const r1 = runMonitoring(ws, "2026-11-29");
    const cats = r1.alerts.map((a) => a.category);
    expect(cats).toContain("holding_period_near");
    expect(cats).toContain("catalyst_delayed");
    expect(r1.alerts.some((a) => a.ruleId === "mhp-r1")).toBe(true); // visit growth 2.1% vs 3.0%
    ws.alerts = r1.alerts;
    expect(runMonitoring(ws, "2026-11-29").alerts).toHaveLength(0);
  });
});

describe("workbook calculation worker", () => {
  it("recalculates edits, reports outputs and returns a patched workbook", async () => {
    const b64 = fs.readFileSync(path.join(ROOT, "fixtures/sample-models/Master_Demonstration_Model.xlsx")).toString("base64");
    const r = await handleRecalc({ workbookBase64: b64, edits: [{ cell: "Assumptions!F10", value: 0 }], outputs: ["DCF Valuation!C35"], returnWorkbook: true });
    expect(r.outputs["DCF Valuation!C35"] as number).toBeCloseTo(expected.master.sensitivity.sharePrice, 6);
    const e = new WorkbookEngine(await readWorkbook(Buffer.from(r.workbookBase64!, "base64")));
    expect(e.info("Assumptions!F10").value).toBe(0);
    await expect(handleRecalc({ workbookBase64: b64, edits: [{ cell: "Income Statement!F5", value: 1 }], outputs: [] })).rejects.toThrow(/formula/);
  });
});

describe("native model export", () => {
  it("formula workbook recalculates to the engine's DCF", async () => {
    const inputs = { company: "T", baseRevenue: 1840, growth: [0.06, 0.055, 0.05, 0.045, 0.04], ebitdaMargin: [0.182, 0.186, 0.19, 0.193, 0.195], daPct: 0.038, capexPct: 0.045, nwcPct: 0.12, taxRate: 0.25, wacc: 0.09, terminalGrowth: 0.025, exitMultiple: 9, netDebt: 620, dilutedShares: 74.5, currentPrice: 31, peerEvEbitda: 9.5 };
    const r = runNativeModel(inputs);
    const e = new WorkbookEngine(await readWorkbook(await nativeModelWorkbook(inputs)));
    e.recalc();
    expect(e.getNumber("DCF!B33")!).toBeCloseTo(r.perp!.perShare, 8);
    expect(e.getNumber("DCF!B36")!).toBeCloseTo(r.exit.perShare, 8);
    expect(r.perp!.perShare).toBeCloseTo(expected.dcf.sharePrice, 6);
  });
});

describe("reports", () => {
  it("holdings review and postmortem contain deterministic, source-labelled content", () => {
    const ws = seedWorkspace();
    ws.alerts = runMonitoring(ws, "2026-11-29").alerts;
    const md = holdingsReviewMarkdown(ws, "SYN.MHP", "2026-08-01", "2026-11-29");
    expect(md).toMatch(/SYNTHETIC/);
    expect(md).toMatch(/Same-facility visit growth/);
    expect(md).toMatch(/Threshold breached|Below expectations/);
    expect(postmortemMarkdown(ws, "thesis-mhp")).toMatch(/Forecasts vs outcomes/);
  });
});
