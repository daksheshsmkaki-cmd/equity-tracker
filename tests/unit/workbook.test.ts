import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { readWorkbook, WorkbookReadError } from "@/lib/workbook-engine/reader";
import { WorkbookEngine } from "@/lib/workbook-engine/engine";
import { detectAssumptions, detectOutputs, detectSeries, headlineOutputs } from "@/lib/workbook-engine/analysis";
import { patchWorkbook } from "@/lib/workbook-engine/export";
import expected from "@/fixtures/synthetic/expected_calculations.json";

const MODELS = path.resolve(import.meta.dirname, "../../fixtures/sample-models");
const load = (f: string) => new Uint8Array(fs.readFileSync(path.join(MODELS, f)));

describe("Master demonstration workbook", () => {
  let bytes: Uint8Array;
  let engine: WorkbookEngine;
  beforeAll(async () => {
    bytes = load("Master_Demonstration_Model.xlsx");
    engine = new WorkbookEngine(await readWorkbook(bytes, "Master_Demonstration_Model.xlsx"));
    engine.recalc();
  });

  it("inspects sheets, formulas, named ranges and cross-sheet references", () => {
    const r = engine.wb.report;
    expect(engine.wb.sheets.map((s) => s.name)).toEqual([
      "Cover",
      "Assumptions",
      "Scenarios",
      "Historical Financials",
      "Revenue Build",
      "Operating Model",
      "Working Capital",
      "Debt Schedule",
      "Income Statement",
      "Cash Flow Statement",
      "Balance Sheet",
      "DCF Valuation",
      "Trading Comparables",
      "Sensitivity",
      "Output Summary",
      "Sources",
    ]);
    expect(r.stats.formulaCells).toBeGreaterThan(1000);
    expect(r.stats.namedRanges).toBeGreaterThanOrEqual(10);
    expect(r.stats.crossSheetFormulas).toBeGreaterThan(200);
    expect(r.stats.unsupportedFunctions).toEqual([]);
    expect(r.supported).toBe(true);
    expect(engine.info("Revenue Build!F26").formula).toBe("F24*F25");
  });

  it("recalculates to the independent reference values (base case)", () => {
    const base = expected.master.cases.base;
    expect(engine.getName("Share_Price") as number).toBeCloseTo(base.sharePrice, 6);
    expect(engine.getName("Enterprise_Value") as number).toBeCloseTo(base.enterpriseValue, 4);
    base.years.forEach((y, t) => {
      const col = "FGHIJ"[t];
      expect(engine.getNumber(`Income Statement!${col}5`)!).toBeCloseTo(y.revenue, 6);
      expect(engine.getNumber(`Income Statement!${col}23`)!).toBeCloseTo(y.eps, 8);
    });
  });

  it("keeps the balance sheet balanced and cash reconciled in every scenario", () => {
    for (const c of [1, 2, 3]) {
      engine.clearInputs();
      engine.setInput("Assumptions!C6", c);
      engine.recalc();
      for (const col of "CDEFGHIJ") expect(engine.getNumber(`Balance Sheet!${col}23`)).toBe(0);
      for (const col of "FGHIJ") expect(engine.getNumber(`Cash Flow Statement!${col}17`)).toBeCloseTo(engine.getNumber(`Balance Sheet!${col}5`)!, 9);
    }
    engine.clearInputs();
    engine.recalc();
  });

  it("propagates an assumption change through cross-sheet formulas", () => {
    engine.setInput("Assumptions!F10", 0.0);
    engine.recalc();
    expect(engine.getName("Share_Price") as number).toBeCloseTo(expected.master.sensitivity.sharePrice, 6);
    expect(engine.getName("Share_Price") as number).toBeLessThan(expected.master.cases.base.sharePrice);
    engine.clearInputs();
    engine.recalc();
    expect(engine.getName("Share_Price") as number).toBeCloseTo(expected.master.cases.base.sharePrice, 6);
  });

  it("refuses to overwrite formula cells as inputs", () => {
    expect(() => engine.setInput("Income Statement!F5", 1)).toThrow();
  });

  it("detects assumptions, protects historicals, and finds outputs", () => {
    const a = detectAssumptions(engine);
    const byKey = new Map(a.map((x) => [x.key, x]));
    const wacc = byKey.get("Assumptions!C40")!;
    expect(wacc.category).toBe("wacc");
    expect(wacc.namedRange).toBe("WACC");
    expect(wacc.valueType).toBe("percent");
    expect(byKey.get("Assumptions!F10")!.period).toBe("FY2026E");
    expect(byKey.get("Assumptions!F10")!.confidence).toBeGreaterThan(0.6);
    const hist = byKey.get("Historical Financials!E22");
    expect(hist?.isHistorical).toBe(true);
    // Headline outputs
    const outs = headlineOutputs(detectOutputs(engine));
    expect(outs[0].namedRange).toBe("Share_Price");
    expect(detectSeries(engine).some((s) => s.category === "revenue" && s.points.length >= 5)).toBe(true);
  });

  it("traces the dependency chain from an assumption to the price target", () => {
    const chain = engine.chain("Assumptions!F10", "DCF Valuation!C35");
    expect(chain).not.toBeNull();
    expect(chain![0]).toBe("Assumptions!F10");
    expect(chain!.at(-1)).toBe("DCF Valuation!C35");
    expect(chain!.some((k) => k.startsWith("Revenue Build!"))).toBe(true);
  });

  it("exports a modified workbook with formulas preserved and the original untouched", async () => {
    const before = createHash("sha256").update(bytes).digest("hex");
    engine.setInput("Assumptions!F10", 0.0);
    engine.recalc();
    const res = await patchWorkbook(bytes, engine.wb, [{ sheet: "Assumptions", addr: "F10", value: 0.0 }], { computed: (k) => engine.get(k) });
    expect(res.editedCells).toEqual(["Assumptions!F10"]);
    expect(res.warnings).toEqual([]);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(before);

    // Reopen with our reader
    const reopened = new WorkbookEngine(await readWorkbook(res.bytes, "export.xlsx"));
    expect(reopened.info("Assumptions!F10").value).toBe(0);
    expect(reopened.info("Revenue Build!F26").formula).toBe("F24*F25");
    expect(reopened.wb.names.length).toBe(engine.wb.names.length);
    expect(reopened.wb.sheets.map((s) => s.name)).toEqual(engine.wb.sheets.map((s) => s.name));
    reopened.recalc();
    expect(reopened.getName("Share_Price") as number).toBeCloseTo(expected.master.sensitivity.sharePrice, 6);
    // cached value written for previewers
    expect(reopened.info("DCF Valuation!C35").cached as number).toBeCloseTo(expected.master.sensitivity.sharePrice, 6);

    // Reopen with an independent library (ExcelJS) and check formulas/styles survive
    const xl = new ExcelJS.Workbook();
    await xl.xlsx.load(Buffer.from(res.bytes) as any);
    const ws = xl.getWorksheet("Revenue Build")!;
    expect((ws.getCell("F26").value as any).formula).toBe("F24*F25");
    expect(xl.getWorksheet("Assumptions")!.getCell("F10").font?.color?.argb).toBe("FF0000FF");
    const zip = await JSZip.loadAsync(res.bytes);
    expect(await zip.file("xl/workbook.xml")!.async("string")).toMatch(/fullCalcOnLoad="1"/);
    // untouched parts are byte-identical
    const orig = await JSZip.loadAsync(bytes);
    expect(await zip.file("xl/styles.xml")!.async("string")).toBe(await orig.file("xl/styles.xml")!.async("string"));
    engine.clearInputs();
    engine.recalc();
  });
});

describe("other sample workbooks", () => {
  it("DCF_Valuation matches the reference DCF", async () => {
    const e = new WorkbookEngine(await readWorkbook(load("DCF_Valuation.xlsx")));
    e.recalc();
    expect(e.getName("Share_Price") as number).toBeCloseTo(expected.dcf.sharePrice, 8);
    // NPV() check row equals the explicit PV sum
    expect(e.getNumber("DCF!C31")!).toBeCloseTo(e.getNumber("DCF!F25")! + e.getNumber("DCF!G25")! + e.getNumber("DCF!H25")! + e.getNumber("DCF!I25")! + e.getNumber("DCF!J25")!, 8);
  });

  it("Three_Statement_Model balances every year", async () => {
    const e = new WorkbookEngine(await readWorkbook(load("Three_Statement_Model.xlsx")));
    e.recalc();
    for (const c of "EFGHIJ") expect(e.getNumber(`Model!${c}47`)).toBe(0);
  });

  it("Scenario_Analysis: IRR of price path equals annualised return; selector switches case", async () => {
    const e = new WorkbookEngine(await readWorkbook(load("Scenario_Analysis.xlsx")));
    e.recalc();
    expect(e.getNumber("Scenarios!D20")!).toBeCloseTo(e.getNumber("Scenarios!D19")!, 8);
    e.setInput("Scenarios!F5", 3);
    e.recalc();
    expect(e.getNumber("Scenarios!F18")).toBe(e.getNumber("Scenarios!E18"));
  });

  it("Trading_Comparables computes weighted and filtered statistics", async () => {
    const e = new WorkbookEngine(await readWorkbook(load("Trading_Comparables.xlsx")));
    e.recalc();
    const mean = e.getNumber("Comps!N12")!;
    e.setInput("Comps!P8", 0);
    e.recalc();
    expect(e.getNumber("Comps!N12")).not.toBeCloseTo(mean, 6);
    expect(e.getNumber("Comps!L14")).toBe(5);
  });
});

describe("compatibility detection", () => {
  async function makeWorkbook(build: (ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook) => void) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("S");
    build(ws, wb);
    return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  }

  it("flags Bloomberg / Capital IQ add-in functions and unsupported functions, keeping cached values", async () => {
    const bytes = await makeWorkbook((ws) => {
      ws.getCell("A1").value = { formula: 'BDP("HCA US Equity","PX_LAST")', result: 300 } as any;
      ws.getCell("A2").value = { formula: 'CIQ("NYSE:HCA","IQ_TOTAL_REV")', result: 70000 } as any;
      ws.getCell("A3").value = { formula: "FORECAST.ETS(1,B1:B3,C1:C3)", result: 5 } as any;
      ws.getCell("A4").value = { formula: "A1*2", result: 600 } as any;
    });
    const wb = await readWorkbook(bytes);
    const codes = wb.report.issues.map((i) => i.code);
    expect(codes).toContain("addin_functions");
    expect(codes).toContain("unsupported_function");
    const e = new WorkbookEngine(wb);
    e.recalc();
    expect(e.get("S!A1")).toBe(300); // cached value retained
    expect(e.get("S!A4")).toBe(600);
    expect(e.isUnresolvedDependency("S!A1")).toBe(true);
  });

  it("detects circular references without hanging", async () => {
    const bytes = await makeWorkbook((ws) => {
      ws.getCell("A1").value = { formula: "B1+1" } as any;
      ws.getCell("B1").value = { formula: "A1+1" } as any;
    });
    const e = new WorkbookEngine(await readWorkbook(bytes));
    const res = e.recalc();
    expect(res.circular.length).toBeGreaterThan(0);
  });

  it("rejects non-xlsx and encrypted files", async () => {
    await expect(readWorkbook(new TextEncoder().encode("hello"))).rejects.toBeInstanceOf(WorkbookReadError);
    const cfb = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]);
    await expect(readWorkbook(cfb)).rejects.toMatchObject({ code: "encrypted_or_xls" });
  });

  it("detects macros and external links in the package", async () => {
    const bytes = await makeWorkbook((ws) => (ws.getCell("A1").value = 1));
    const zip = await JSZip.loadAsync(bytes);
    zip.file("xl/vbaProject.bin", "fake");
    zip.file("xl/externalLinks/externalLink1.xml", "<externalLink/>");
    const out = await zip.generateAsync({ type: "uint8array" });
    const wb = await readWorkbook(out);
    const codes = wb.report.issues.map((i) => i.code);
    expect(codes).toContain("macros");
    expect(codes).toContain("external_links");
  });

  it("rejects zip bombs by compression ratio", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", "<Types/>");
    zip.file("xl/big.xml", "a".repeat(30_000_000));
    const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    await expect(readWorkbook(out)).rejects.toMatchObject({ code: "zip_bomb" });
  });

  it("expands shared formulas written by Excel", async () => {
    // Build a sheet XML by hand with a shared formula block
    const bytes = await makeWorkbook((ws) => {
      ws.getCell("A1").value = 1;
      ws.getCell("A2").value = 2;
      ws.getCell("A3").value = 3;
      ws.getCell("B1").value = { formula: "A1*10" } as any;
    });
    const zip = await JSZip.loadAsync(bytes);
    let xml = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    xml = xml.replace(/<c r="B1"([^>]*)><f>A1\*10<\/f>(<v>[^<]*<\/v>)?<\/c>/, '<c r="B1"$1><f t="shared" ref="B1:B3" si="0">A1*10</f></c>');
    xml = xml.replace(/(<row r="2"[^>]*>[\s\S]*?)(<\/row>)/, '$1<c r="B2"><f t="shared" si="0"/></c>$2');
    xml = xml.replace(/(<row r="3"[^>]*>[\s\S]*?)(<\/row>)/, '$1<c r="B3"><f t="shared" si="0"/></c>$2');
    zip.file("xl/worksheets/sheet1.xml", xml);
    const e = new WorkbookEngine(await readWorkbook(await zip.generateAsync({ type: "uint8array" })));
    e.recalc();
    expect(e.info("S!B3").formula).toBe("A3*10");
    expect(e.get("S!B3")).toBe(30);
  });
});
