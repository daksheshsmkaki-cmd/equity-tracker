/**
 * Regenerates every sample workbook in fixtures/sample-models (and public/sample-models for the demo).
 *   npm run generate:models
 * Workbooks are formula-driven. After generation each file is opened with the Equity Tracker
 * engine, recalculated, and the computed values are written into the cached-value slots so that
 * file previewers show numbers; Excel recalculates fully on open (fullCalcOnLoad).
 * The Meridian model is cross-checked against an independent JavaScript simulation.
 */
import fs from "node:fs";
import path from "node:path";
import { readWorkbook } from "../lib/workbook-engine/reader";
import { WorkbookEngine } from "../lib/workbook-engine/engine";
import { patchWorkbook } from "../lib/workbook-engine/export";
import { buildMeridianWorkbook, forecast, historicals, VALUATION } from "./models/meridian";
import { compsWorkbook, dcfWorkbook, northfieldExpected, scenarioWorkbook, threeStatementWorkbook } from "./models/simple";
import type { ModelBuilder } from "./models/builder";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = [path.join(ROOT, "fixtures/sample-models"), path.join(ROOT, "public/sample-models")];
for (const d of OUT) fs.mkdirSync(d, { recursive: true });

async function finalize(name: string, raw: ArrayBuffer | Uint8Array) {
  const model = await readWorkbook(raw, name);
  const engine = new WorkbookEngine(model);
  const res = engine.recalc();
  const errs = res.errors.filter((e) => e.code !== "#N/A");
  if (errs.length) {
    console.error(`${name}: ${errs.length} formula errors`, errs.slice(0, 10));
    process.exitCode = 1;
  }
  const patched = await patchWorkbook(raw, model, [], { computed: (k) => engine.get(k) });
  for (const d of OUT) fs.writeFileSync(path.join(d, name), patched.bytes);
  console.log(`${name.padEnd(34)} sheets=${model.sheets.length} formulas=${engine.formulaCount} recalc=${res.durationMs.toFixed(1)}ms errors=${errs.length}`);
  return { model, engine };
}

async function fromBuilder(name: string, b: ModelBuilder) {
  const wb = await b.build();
  const buf = await wb.xlsx.writeBuffer();
  return finalize(name, new Uint8Array(buf as ArrayBuffer));
}

const close = (a: number | null, b: number, tol = 1e-6) => a !== null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

async function main() {
  // ---- Master + healthcare (Meridian, fictional) ----
  const master = await buildMeridianWorkbook("master");
  const masterBuf = new Uint8Array((await master.wb.xlsx.writeBuffer()) as ArrayBuffer);
  const { engine } = await finalize("Master_Demonstration_Model.xlsx", masterBuf);

  const hc = await buildMeridianWorkbook("healthcare");
  await finalize("Healthcare_Operating_Model.xlsx", new Uint8Array((await hc.wb.xlsx.writeBuffer()) as ArrayBuffer));

  const cols = ["F", "G", "H", "I", "J"];
  const cases: Record<string, unknown> = {};
  let mismatches = 0;
  for (const [idx, label] of [
    [0, "bear"],
    [1, "base"],
    [2, "bull"],
  ] as const) {
    engine.clearInputs();
    engine.setInput("Assumptions!C6", idx + 1);
    engine.recalc();
    const sim = forecast(idx);
    const checks: [string, number | null, number][] = [
      ["Share_Price", engine.getName("Share_Price") as number, sim.valuation.price],
      ["Enterprise_Value", engine.getName("Enterprise_Value") as number, sim.valuation.ev],
      ["Equity_Value", engine.getName("Equity_Value") as number, sim.valuation.equity],
    ];
    cols.forEach((c, t) => {
      checks.push([`Income Statement!${c}5 revenue`, engine.getNumber(`Income Statement!${c}5`), sim.years[t].rev]);
      checks.push([`Income Statement!${c}11 EBITDA`, engine.getNumber(`Income Statement!${c}11`), sim.years[t].ebitda]);
      checks.push([`Income Statement!${c}23 EPS`, engine.getNumber(`Income Statement!${c}23`), sim.years[t].eps]);
      checks.push([`DCF Valuation!${c}13 UFCF`, engine.getNumber(`DCF Valuation!${c}13`), sim.years[t].ufcf]);
      checks.push([`Balance Sheet!${c}5 cash`, engine.getNumber(`Balance Sheet!${c}5`), sim.years[t].cash]);
      checks.push([`Balance Sheet!${c}23 check`, engine.getNumber(`Balance Sheet!${c}23`), 0]);
    });
    for (const [k, a, b] of checks)
      if (!close(a, b)) {
        mismatches++;
        console.error(`MISMATCH ${label} ${k}: engine=${a} reference=${b}`);
      }
    cases[label] = {
      scenarioIndex: idx + 1,
      sharePrice: sim.valuation.price,
      enterpriseValue: sim.valuation.ev,
      equityValue: sim.valuation.equity,
      pricePerpetuity: sim.valuation.pricePerp,
      priceExitMultiple: sim.valuation.priceExit,
      upside: sim.valuation.upside,
      years: sim.years.map((y, t) => ({ period: `FY${2026 + t}E`, revenue: y.rev, ebitda: y.ebitda, eps: y.eps, ufcf: y.ufcf, cash: y.cash, netIncome: y.ni })),
    };
  }
  // Sensitivity of a single driver (used by tests)
  const sensitivity = {
    description: "FY2026E same-facility visit growth lowered by 300 bps (Assumptions!F10) with base case",
    edit: { cell: "Assumptions!F10", from: 0.03, to: 0.0 },
    sharePrice: forecast(1, { g_sf: [0.0, 0.028, 0.026, 0.025, 0.024] }).valuation.price,
  };
  engine.clearInputs();
  engine.recalc();
  if (mismatches) {
    console.error(`${mismatches} engine/reference mismatches`);
    process.exitCode = 1;
  } else console.log("Master model: engine matches independent reference simulation for bear/base/bull ✓");

  const nf = northfieldExpected();
  const dcf = await fromBuilder("DCF_Valuation.xlsx", dcfWorkbook());
  const dcfPx = dcf.engine.getName("Share_Price") as number;
  if (!close(dcfPx, nf.price)) {
    console.error(`DCF_Valuation mismatch: ${dcfPx} vs ${nf.price}`);
    process.exitCode = 1;
  }
  const ts = await fromBuilder("Three_Statement_Model.xlsx", threeStatementWorkbook());
  for (const c of cols) {
    const chk = ts.engine.getNumber(`Model!${c}47`);
    if (chk !== 0) {
      console.error(`Three statement balance check ${c}: ${chk}`);
      process.exitCode = 1;
    }
  }
  await fromBuilder("Trading_Comparables.xlsx", compsWorkbook());
  const sc = await fromBuilder("Scenario_Analysis.xlsx", scenarioWorkbook());

  const expected = {
    _notice: "SYNTHETIC reference outputs for FICTIONAL companies, produced by an independent JavaScript implementation of the model logic (scripts/models). Used by automated tests.",
    generatedBy: "scripts/generate-sample-models.ts",
    master: {
      file: "Master_Demonstration_Model.xlsx",
      company: "Meridian Health Partners, Inc. (fictional)",
      valuationInputs: VALUATION,
      historicalFY2025: historicals()[2],
      cases,
      sensitivity,
    },
    dcf: { file: "DCF_Valuation.xlsx", sharePrice: nf.price, enterpriseValue: nf.ev, ufcf: nf.ufcf },
    scenario: { file: "Scenario_Analysis.xlsx", baseImpliedPrice: sc.engine.getNumber("Scenarios!D18"), baseIrr: sc.engine.getNumber("Scenarios!D19") },
  };
  fs.mkdirSync(path.join(ROOT, "fixtures/synthetic"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "fixtures/synthetic/expected_calculations.json"), JSON.stringify(expected, null, 2));
  console.log("wrote fixtures/synthetic/expected_calculations.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
