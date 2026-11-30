/**
 * Meridian Health Partners, Inc. — a FICTIONAL healthcare services company.
 * All figures are synthetic. The simulation below is an independent reference implementation of
 * the workbook logic: it generates the historical columns and the expected forecast outputs used
 * by tests (fixtures/synthetic/expected_calculations.json).
 */
import { FMT, HIST, ModelBuilder, PROJ, type RowDef, type SheetDef } from "./builder";

export const COMPANY = "Meridian Health Partners, Inc.";
export const TICKER = "SYN.MHP";

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

export const HIST_DRIVERS = {
  openings: [6, 6, 6],
  g_sf: [0.03, 0.03, 0.026],
  mix: [0.041, 0.04, 0.04],
  opRate: [0.028, 0.026, 0.024],
  ipRate: [0.034, 0.032, 0.03],
  collect: [0.96, 0.962, 0.964],
  fte: [158, 159, 160],
  wage: [0.05, 0.042, 0.038],
  supplies: [0.154, 0.152, 0.15],
  other: [0.165, 0.162, 0.16],
  corp: [0.049, 0.047, 0.046],
  da: [0.044, 0.045, 0.045],
  mcapex: [0.031, 0.03, 0.03],
  capexNew: [11.0, 11.5, 12.0],
  dso: [50, 49, 48],
  dio: [31, 30, 30],
  dpo: [34, 35, 35],
  accrued: [0.08, 0.08, 0.08],
  tax: [0.24, 0.24, 0.24],
  rate: [0.068, 0.07, 0.07],
  cashRate: [0.025, 0.035, 0.035],
  repay: [25, 25, 25],
  buyback: [40, 45, 50],
  repoPrice: [40, 44, 48],
  dividends: [25, 28, 30],
};

export const OPENING_FY2022 = {
  facEnd: 112,
  vpf: 39.8,
  revPerVisit: 238,
  revPerAdm: 8.6,
  costPerFte: 74.0,
  shares: 88.0,
  cash: 320,
  ar: 400,
  inv: 38,
  otherCA: 60,
  ppe: 1100,
  goodwill: 650,
  ap: 230,
  accruedLiab: 120,
  otherCL: 90,
  debt: 1400,
  otherLTL: 150,
};

export const BASE_DRIVERS = {
  g_sf: [0.03, 0.028, 0.026, 0.025, 0.024],
  openings: [6, 6, 5, 5, 4],
  mix: [0.04, 0.04, 0.04, 0.04, 0.04],
  opRate: [0.025, 0.024, 0.023, 0.022, 0.022],
  ipRate: [0.03, 0.029, 0.028, 0.027, 0.026],
  collect: [0.965, 0.965, 0.965, 0.965, 0.965],
  fte: [162, 164, 166, 168, 170],
  wage: [0.04, 0.039, 0.038, 0.037, 0.036],
  supplies: [0.15, 0.149, 0.148, 0.147, 0.146],
  other: [0.159, 0.158, 0.157, 0.156, 0.155],
  corp: [0.045, 0.044, 0.043, 0.042, 0.041],
  da: [0.045, 0.045, 0.045, 0.045, 0.045],
  mcapex: [0.03, 0.03, 0.03, 0.03, 0.03],
  capexNew: [12.0, 12.4, 12.8, 13.2, 13.6],
  dso: [47, 47, 47, 47, 47],
  dio: [30, 30, 30, 30, 30],
  dpo: [35, 35, 35, 35, 35],
  accrued: [0.08, 0.08, 0.08, 0.08, 0.08],
  tax: [0.24, 0.24, 0.24, 0.24, 0.24],
  rate: [0.07, 0.07, 0.07, 0.07, 0.07],
  cashRate: [0.03, 0.03, 0.03, 0.03, 0.03],
  repay: [50, 50, 50, 50, 50],
  buyback: [60, 60, 60, 60, 60],
  repoPrice: [58, 58, 58, 58, 58],
  dividends: [32, 34, 36, 38, 40],
};

export const VALUATION = { wacc: 0.085, tg: 0.0275, exitMult: 10.0, perpWeight: 0.5, price: 58.0 };

export const SCENARIOS = {
  visitAdj: [-0.0075, 0, 0.005],
  reimbAdj: [-0.005, 0, 0.0025],
  wageAdj: [0.005, 0, -0.0025],
};

type Drivers = typeof BASE_DRIVERS;
interface YearState {
  facEnd: number;
  vpf: number;
  revPerVisit: number;
  revPerAdm: number;
  costPerFte: number;
  shares: number;
  cash: number;
  ar: number;
  inv: number;
  otherCA: number;
  ppe: number;
  goodwill: number;
  ap: number;
  accruedLiab: number;
  otherCL: number;
  debt: number;
  otherLTL: number;
  equity: number;
}

function step(prev: YearState, d: Record<string, number>, adj = { visit: 0, reimb: 0, wage: 0 }, round = false) {
  const R = round ? r1 : (x: number) => x;
  const facBeg = prev.facEnd;
  const facEnd = facBeg + d.openings;
  const avgFac = (facBeg + facEnd) / 2;
  const sfg = d.g_sf + adj.visit;
  const vpf = prev.vpf * (1 + sfg);
  const visits = avgFac * vpf;
  const admissions = visits * d.mix;
  const opRate = d.opRate + adj.reimb;
  const ipRate = d.ipRate + adj.reimb;
  const revPerVisit = prev.revPerVisit * (1 + opRate);
  const revPerAdm = prev.revPerAdm * (1 + ipRate);
  const grossOp = (visits * revPerVisit) / 1000;
  const grossIp = admissions * revPerAdm;
  const rev = (grossOp + grossIp) * d.collect;
  const fte = avgFac * d.fte;
  const wage = d.wage + adj.wage;
  const costPerFte = prev.costPerFte * (1 + wage);
  const salaries = (fte * costPerFte) / 1000;
  const supplies = rev * d.supplies;
  const other = rev * d.other;
  const corp = rev * d.corp;
  const ebitda = rev - (salaries + supplies + other + corp);
  const da = rev * d.da;
  const ebit = ebitda - da;
  const capex = rev * d.mcapex + d.openings * d.capexNew;
  const ar = (rev * d.dso) / 365;
  const inv = (supplies * d.dio) / 365;
  const ap = ((supplies + other) * d.dpo) / 365;
  const accruedLiab = salaries * d.accrued;
  const nwcPrev = prev.ar + prev.inv - prev.ap - prev.accruedLiab;
  const nwc = ar + inv - ap - accruedLiab;
  const dNwc = nwc - nwcPrev;
  const repay = Math.min(d.repay, prev.debt);
  const debt = prev.debt - repay;
  const intExp = prev.debt * d.rate;
  const intInc = prev.cash * d.cashRate;
  const ebt = ebit - intExp + intInc;
  const taxes = Math.max(0, ebt) * d.tax;
  const ni = ebt - taxes;
  const shares = prev.shares - d.buyback / d.repoPrice;
  const eps = ni / shares;
  const cfo = ni + da - dNwc;
  const cff = -repay - d.buyback - d.dividends;
  const cashEnd = prev.cash + cfo - capex + cff;
  const ppe = prev.ppe + capex - da;
  const equity = prev.equity + ni - d.dividends - d.buyback;
  const nopat = ebit * (1 - d.tax);
  const ufcf = nopat + da - capex - dNwc;
  const flows = { facBeg, facEnd, avgFac, sfg, vpf, visits, admissions, revPerVisit, revPerAdm, grossOp, grossIp, rev, fte, costPerFte, salaries, supplies, other, corp, ebitda, da, ebit, capex, ar, inv, ap, accruedLiab, nwc, dNwc, repay, debt, intExp, intInc, ebt, taxes, ni, shares, eps, cfo, cashEnd, ppe, equity, ufcf, nopat, wage, opRate, ipRate };
  const state: YearState = {
    facEnd,
    vpf: round ? r2(vpf) : vpf,
    revPerVisit: round ? r2(revPerVisit) : revPerVisit,
    revPerAdm: round ? r2(revPerAdm) : revPerAdm,
    costPerFte: round ? r2(costPerFte) : costPerFte,
    shares: round ? r2(shares) : shares,
    cash: R(cashEnd),
    ar: R(ar),
    inv: R(inv),
    otherCA: prev.otherCA,
    ppe: R(ppe),
    goodwill: prev.goodwill,
    ap: R(ap),
    accruedLiab: R(accruedLiab),
    otherCL: prev.otherCL,
    debt,
    otherLTL: prev.otherLTL,
    equity: 0,
  };
  // equity plugs to rounded balances for reported (historical) years so the reported balance sheet balances exactly
  const assets = state.cash + state.ar + state.inv + state.otherCA + state.ppe + state.goodwill;
  const liab = state.ap + state.accruedLiab + state.otherCL + state.debt + state.otherLTL;
  state.equity = round ? r1(assets - liab) : equity;
  return { flows, state };
}

const pick = (d: Record<string, number[]>, i: number) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v[i]]));

export interface HistYear {
  [k: string]: number;
}

/** Historical (reported-style, rounded) years FY2023A–FY2025A. */
export function historicals() {
  const o = OPENING_FY2022;
  let prev: YearState = { ...o, equity: 0 };
  prev.equity = r1(o.cash + o.ar + o.inv + o.otherCA + o.ppe + o.goodwill - (o.ap + o.accruedLiab + o.otherCL + o.debt + o.otherLTL));
  const years: HistYear[] = [];
  for (let i = 0; i < 3; i++) {
    const d = pick(HIST_DRIVERS, i);
    const { flows, state } = step(prev, d, undefined, true);
    const rev = r1(flows.rev);
    const salaries = r1(flows.salaries);
    const supplies = r1(flows.supplies);
    const other = r1(flows.other);
    const corp = r1(flows.corp);
    const da = r1(flows.da);
    const intExp = r1(flows.intExp);
    const intInc = r1(flows.intInc);
    const ebt = rev - salaries - supplies - other - corp - da - intExp + intInc;
    const taxes = r1(Math.max(0, ebt) * d.tax);
    const ni = ebt - taxes;
    const capex = r1(flows.capex);
    years.push({
      ...state,
      openings: d.openings,
      g_sf: d.g_sf,
      mix: d.mix,
      opRate: d.opRate,
      ipRate: d.ipRate,
      collect: d.collect,
      wage: d.wage,
      visits: r1(flows.visits),
      admissions: r1(flows.admissions),
      fte: Math.round(flows.fte),
      rev,
      salaries,
      supplies,
      other,
      corp,
      da,
      intExp,
      intInc,
      taxes,
      ni,
      capex,
      repay: flows.repay,
      buyback: d.buyback,
      dividends: d.dividends,
      cfo: 0, // set below from balance-sheet changes for internal consistency
    });
    prev = state;
  }
  // derive CFO so that reported cash reconciles: cash_t = cash_{t-1} + CFO - capex - repay - buyback - dividends
  let prevCash = OPENING_FY2022.cash;
  for (const y of years) {
    y.cfo = r1(y.cash - prevCash + y.capex + y.repay + y.buyback + y.dividends);
    prevCash = y.cash;
  }
  return years;
}

/** Independent forecast for a scenario index (0 bear, 1 base, 2 bull), optional driver overrides. */
export function forecast(caseIdx = 1, overrides: Partial<Record<keyof Drivers, number[]>> = {}, val = VALUATION) {
  const hist = historicals();
  const h = hist[2];
  let prev: YearState = {
    facEnd: h.facEnd,
    vpf: h.vpf,
    revPerVisit: h.revPerVisit,
    revPerAdm: h.revPerAdm,
    costPerFte: h.costPerFte,
    shares: h.shares,
    cash: h.cash,
    ar: h.ar,
    inv: h.inv,
    otherCA: h.otherCA,
    ppe: h.ppe,
    goodwill: h.goodwill,
    ap: h.ap,
    accruedLiab: h.accruedLiab,
    otherCL: h.otherCL,
    debt: h.debt,
    otherLTL: h.otherLTL,
    equity: h.equity,
  };
  const drivers = { ...BASE_DRIVERS, ...overrides } as Drivers;
  const adj = { visit: SCENARIOS.visitAdj[caseIdx], reimb: SCENARIOS.reimbAdj[caseIdx], wage: SCENARIOS.wageAdj[caseIdx] };
  const years = [];
  for (let i = 0; i < 5; i++) {
    const { flows, state } = step(prev, pick(drivers, i), adj, false);
    years.push({ ...flows, cash: flows.cashEnd, balanceCheck: 0 });
    prev = state;
  }
  const df = years.map((_, t) => 1 / Math.pow(1 + val.wacc, t + 1));
  const sumPv = years.reduce((s, y, t) => s + y.ufcf * df[t], 0);
  const last = years[4];
  const tvPerp = (last.ufcf * (1 + val.tg)) / (val.wacc - val.tg);
  const tvExit = last.ebitda * val.exitMult;
  const evPerp = sumPv + tvPerp * df[4];
  const evExit = sumPv + tvExit * df[4];
  const netDebt = h.debt - h.cash;
  const shares = h.shares;
  const ev = val.perpWeight * evPerp + (1 - val.perpWeight) * evExit;
  const equity = ev - netDebt;
  const price = equity / shares;
  return {
    years,
    valuation: {
      sumPv,
      tvPerp,
      tvExit,
      evPerp,
      evExit,
      netDebt,
      shares,
      ev,
      equity,
      price,
      pricePerp: (evPerp - netDebt) / shares,
      priceExit: (evExit - netDebt) / shares,
      upside: price / val.price - 1,
    },
  };
}

// ---------------- workbook definition ----------------

export type MeridianVariant = "master" | "healthcare";

export function meridianSheets(variant: MeridianVariant): { defs: SheetDef[]; builder: ModelBuilder } {
  const hist = historicals();
  const H = (key: string) => (c: { i: number }) => hist[c.i][key];
  // B is bound after construction (closures run during build)
  // eslint-disable-next-line prefer-const -- assigned once after the closures that use it are defined
  let B!: ModelBuilder;
  const r = (s: string, k: string, col: string, abs = false) => B.r(s, k, col, abs);
  const A = (k: string, col: string) => r("A", k, col);
  const hl = (k: string) => (c: { col: string }) => `=${r("H", k, c.col)}`; // historical link
  const projDrivers = BASE_DRIVERS as Record<string, number[]>;
  const inp = (k: string) => (c: { i: number }) => projDrivers[k][c.i];
  const includeFull = variant === "master";

  const assumptions: SheetDef = {
    key: "A",
    name: "Assumptions",
    tab: "FF0000FF",
    rows: [
      { type: "title", label: `${COMPANY} (Fictional) — Key Assumptions` },
      { type: "subtitle", label: "$ in millions unless noted · SYNTHETIC demonstration data · Blue = hardcoded input · Black = formula · Green = link to another sheet" },
      { type: "blank" },
      { type: "header", label: "Assumption" },
      { type: "section", label: "Scenario" },
      { key: "case", label: "Active case (1 = Bear, 2 = Base, 3 = Bull)", unit: "#", single: () => 2, fmt: "0", name: "Case" },
      { key: "caseName", label: "Active case name", single: () => `=CHOOSE(C6,"Bear","Base","Bull")` },
      { type: "blank" },
      { type: "section", label: "Volume drivers" },
      { key: "g_sf", label: "Same-facility visit growth", unit: "%", fmt: FMT.pct, hist: hl("g_sf"), proj: inp("g_sf") },
      { key: "openings", label: "New facility openings", unit: "#", fmt: FMT.int, hist: hl("openings"), proj: inp("openings") },
      { key: "mix", label: "Inpatient admission mix (% of visits)", unit: "%", fmt: FMT.pct, hist: hl("mix"), proj: inp("mix") },
      { type: "section", label: "Reimbursement drivers" },
      { key: "opRate", label: "Outpatient reimbursement rate change", unit: "%", fmt: FMT.pct, hist: hl("opRate"), proj: inp("opRate") },
      { key: "ipRate", label: "Inpatient reimbursement rate change", unit: "%", fmt: FMT.pct, hist: hl("ipRate"), proj: inp("ipRate") },
      { key: "collect", label: "Collection rate (net of implicit price concessions)", unit: "%", fmt: FMT.pct, hist: hl("collect"), proj: inp("collect") },
      { type: "section", label: "Cost drivers" },
      { key: "fte", label: "Clinical FTEs per facility", unit: "#", fmt: FMT.int, proj: inp("fte") },
      { key: "wage", label: "Wage inflation (cost per FTE)", unit: "%", fmt: FMT.pct, hist: hl("wage"), proj: inp("wage") },
      { key: "supplies", label: "Supplies (% of revenue)", unit: "%", fmt: FMT.pct, proj: inp("supplies") },
      { key: "other", label: "Other operating expenses (% of revenue)", unit: "%", fmt: FMT.pct, proj: inp("other") },
      { key: "corp", label: "Corporate overhead (% of revenue)", unit: "%", fmt: FMT.pct, proj: inp("corp") },
      { type: "section", label: "Capital & working capital" },
      { key: "da", label: "D&A (% of revenue)", unit: "%", fmt: FMT.pct, proj: inp("da") },
      { key: "mcapex", label: "Maintenance capex (% of revenue)", unit: "%", fmt: FMT.pct, proj: inp("mcapex") },
      { key: "capexNew", label: "Capex per new facility", unit: "$mm", fmt: FMT.mm, proj: inp("capexNew") },
      { key: "dso", label: "Days sales outstanding", unit: "days", fmt: FMT.num1, proj: inp("dso") },
      { key: "dio", label: "Supplies inventory days", unit: "days", fmt: FMT.num1, proj: inp("dio") },
      { key: "dpo", label: "Days payable outstanding", unit: "days", fmt: FMT.num1, proj: inp("dpo") },
      { key: "accrued", label: "Accrued salaries (% of salaries)", unit: "%", fmt: FMT.pct, proj: inp("accrued") },
      { type: "section", label: "Financing & tax" },
      { key: "tax", label: "Effective tax rate", unit: "%", fmt: FMT.pct, proj: inp("tax") },
      { key: "rate", label: "Interest rate on debt", unit: "%", fmt: FMT.pct2, proj: inp("rate") },
      { key: "cashRate", label: "Interest income rate on cash", unit: "%", fmt: FMT.pct2, proj: inp("cashRate") },
      { key: "repay", label: "Scheduled debt repayment", unit: "$mm", fmt: FMT.mm, proj: inp("repay") },
      { key: "buyback", label: "Share repurchases", unit: "$mm", fmt: FMT.mm, proj: inp("buyback") },
      { key: "repoPrice", label: "Average repurchase price", unit: "$", fmt: FMT.usd, proj: inp("repoPrice") },
      { key: "dividends", label: "Dividends paid", unit: "$mm", fmt: FMT.mm, proj: inp("dividends") },
      { type: "section", label: "Valuation" },
      { key: "wacc", label: "WACC", unit: "%", fmt: FMT.pct2, single: () => VALUATION.wacc, name: "WACC" },
      { key: "tg", label: "Terminal growth rate", unit: "%", fmt: FMT.pct2, single: () => VALUATION.tg, name: "Terminal_Growth" },
      { key: "exit", label: "Exit EV / EBITDA multiple", unit: "x", fmt: FMT.x, single: () => VALUATION.exitMult, name: "Exit_Multiple" },
      { key: "w", label: "Perpetuity method weighting in price target", unit: "%", fmt: FMT.pct, single: () => VALUATION.perpWeight, name: "Perpetuity_Weight" },
      { key: "price", label: "Current share price (illustrative)", unit: "$", fmt: FMT.usd, single: () => VALUATION.price, name: "Current_Price" },
      { type: "note", label: "Valuation date: 31-Dec-2025 (end of FY2025A). Cash flows discounted at year end. Net debt and diluted shares as of FY2025A." },
    ],
  };

  const scenarios: SheetDef = {
    key: "SC",
    name: "Scenarios",
    histCols: [],
    projCols: [],
    widths: { A: 52, B: 11, C: 12, D: 12, E: 12, F: 12 },
    rows: [
      { type: "title", label: "Scenario Adjustments" },
      { type: "subtitle", label: "Additive adjustments applied to every forecast year. Select the active case on Assumptions!C6 (named range Case)." },
      { type: "blank" },
      { type: "header", label: "Adjustment", unit: "Units", cells: { C: "Bear", D: "Base", E: "Bull", F: "Active" } },
      { key: "visitAdj", label: "Same-facility visit growth adjustment", unit: "%", fmt: FMT.pct2, cells: { C: SCENARIOS.visitAdj[0], D: SCENARIOS.visitAdj[1], E: SCENARIOS.visitAdj[2], F: "=INDEX(C5:E5,Case)" } },
      { key: "reimbAdj", label: "Reimbursement rate adjustment", unit: "%", fmt: FMT.pct2, cells: { C: SCENARIOS.reimbAdj[0], D: SCENARIOS.reimbAdj[1], E: SCENARIOS.reimbAdj[2], F: "=INDEX(C6:E6,Case)" } },
      { key: "wageAdj", label: "Wage inflation adjustment", unit: "%", fmt: FMT.pct2, cells: { C: SCENARIOS.wageAdj[0], D: SCENARIOS.wageAdj[1], E: SCENARIOS.wageAdj[2], F: "=INDEX(C7:E7,Case)" } },
      { type: "blank" },
      { key: "active", label: "Active case", cells: { F: "=Assumptions!C7" } },
    ],
  };

  const hrow = (key: string, label: string, unit: string, fmt: string, formula?: (c: { col: string }) => string): RowDef => ({
    key,
    label,
    unit,
    fmt,
    hist: formula ? (c) => formula(c) : H(key),
  });
  const historical: SheetDef = {
    key: "H",
    name: "Historical Financials",
    projCols: [],
    rows: [
      { type: "title", label: `${COMPANY} (Fictional) — Historical Financials` },
      { type: "subtitle", label: "SYNTHETIC reported-style figures for a fictional company. $ in millions unless noted. Not real company results." },
      { type: "blank" },
      { type: "header", label: "Line item" },
      { type: "section", label: "Operating KPIs" },
      hrow("facEnd", "Facilities (end of period)", "#", FMT.int),
      hrow("openings", "New facility openings", "#", FMT.int),
      hrow("g_sf", "Same-facility visit growth", "%", FMT.pct),
      hrow("vpf", "Visits per facility", "000s", FMT.num2),
      hrow("visits", "Outpatient visits", "000s", FMT.mm),
      hrow("mix", "Inpatient admission mix", "%", FMT.pct),
      hrow("admissions", "Inpatient admissions", "000s", FMT.mm),
      hrow("opRate", "Outpatient reimbursement rate change", "%", FMT.pct),
      hrow("revPerVisit", "Revenue per outpatient visit", "$", FMT.usd),
      hrow("ipRate", "Inpatient reimbursement rate change", "%", FMT.pct),
      hrow("revPerAdm", "Revenue per inpatient admission", "$000s", FMT.num2),
      hrow("collect", "Collection rate", "%", FMT.pct),
      hrow("fte", "Clinical FTEs", "#", FMT.int),
      hrow("wage", "Wage inflation", "%", FMT.pct),
      hrow("costPerFte", "Average cost per FTE", "$000s", FMT.num2),
      { type: "section", label: "Income statement" },
      hrow("rev", "Net revenue", "$mm", FMT.mm),
      hrow("salaries", "Salaries & benefits", "$mm", FMT.mm),
      hrow("supplies", "Supplies", "$mm", FMT.mm),
      hrow("other", "Other operating expenses", "$mm", FMT.mm),
      hrow("corp", "Corporate overhead", "$mm", FMT.mm),
      { key: "ebitda", label: "EBITDA", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}22-SUM(${c.col}23:${c.col}26)` },
      hrow("da", "Depreciation & amortization", "$mm", FMT.mm),
      { key: "ebit", label: "EBIT", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}27-${c.col}28` },
      hrow("intExp", "Interest expense", "$mm", FMT.mm),
      hrow("intInc", "Interest income", "$mm", FMT.mm),
      { key: "ebt", label: "Pretax income", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}29-${c.col}30+${c.col}31` },
      hrow("taxes", "Income tax expense", "$mm", FMT.mm),
      { key: "ni", label: "Net income", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}32-${c.col}33` },
      hrow("shares", "Diluted shares outstanding", "mm", FMT.num2),
      { key: "eps", label: "Diluted EPS", unit: "$", fmt: FMT.usd, hist: (c) => `=${c.col}34/${c.col}35` },
      { type: "section", label: "Balance sheet" },
      hrow("cash", "Cash & equivalents", "$mm", FMT.mm),
      hrow("ar", "Accounts receivable", "$mm", FMT.mm),
      hrow("inv", "Supplies inventory", "$mm", FMT.mm),
      hrow("otherCA", "Other current assets", "$mm", FMT.mm),
      hrow("ppe", "PP&E, net", "$mm", FMT.mm),
      hrow("goodwill", "Goodwill & intangibles", "$mm", FMT.mm),
      { key: "ta", label: "Total assets", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=SUM(${c.col}38:${c.col}43)` },
      hrow("ap", "Accounts payable", "$mm", FMT.mm),
      hrow("accruedLiab", "Accrued salaries & benefits", "$mm", FMT.mm),
      hrow("otherCL", "Other current liabilities", "$mm", FMT.mm),
      hrow("debt", "Long-term debt", "$mm", FMT.mm),
      hrow("otherLTL", "Other long-term liabilities", "$mm", FMT.mm),
      { key: "tl", label: "Total liabilities", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=SUM(${c.col}45:${c.col}49)` },
      hrow("equity", "Shareholders' equity", "$mm", FMT.mm),
      { key: "tle", label: "Total liabilities & equity", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}50+${c.col}51` },
      { key: "check", label: "Balance check (should be zero)", unit: "$mm", fmt: FMT.mm, hist: (c) => `=ROUND(${c.col}44-${c.col}52,3)` },
      { type: "section", label: "Cash flow" },
      hrow("cfo", "Cash flow from operations", "$mm", FMT.mm),
      hrow("capex", "Capital expenditures", "$mm", FMT.mm),
      hrow("repay", "Debt repayment", "$mm", FMT.mm),
      hrow("buyback", "Share repurchases", "$mm", FMT.mm),
      hrow("dividends", "Dividends paid", "$mm", FMT.mm),
    ],
  };

  const rb: SheetDef = {
    key: "RB",
    name: "Revenue Build",
    rows: [
      { type: "title", label: "Revenue Build — Facilities × Visits × Reimbursement" },
      { type: "subtitle", label: "Volumes in thousands; revenue in $ millions. Scenario adjustments from Scenarios!F5:F7." },
      { type: "blank" },
      { type: "header", label: "Driver" },
      { type: "section", label: "Facilities" },
      { key: "facBeg", label: "Facilities, beginning of period", unit: "#", fmt: FMT.int, proj: (c) => `=${c.prev}8` },
      { key: "openings", label: "New facility openings", unit: "#", fmt: FMT.int, hist: hl("openings"), proj: (c) => `=${A("openings", c.col)}` },
      { key: "facEnd", label: "Facilities, end of period", unit: "#", fmt: FMT.int, total: true, hist: hl("facEnd"), proj: (c) => `=${c.col}6+${c.col}7` },
      { key: "avgFac", label: "Average facilities", unit: "#", fmt: FMT.num1, proj: (c) => `=AVERAGE(${c.col}6,${c.col}8)` },
      { type: "section", label: "Volume" },
      { key: "sfg", label: "Same-facility visit growth (incl. scenario)", unit: "%", fmt: FMT.pct, hist: hl("g_sf"), proj: (c) => `=${A("g_sf", c.col)}+${r("SC", "visitAdj", "F", true)}` },
      { key: "vpf", label: "Visits per facility", unit: "000s", fmt: FMT.num2, hist: hl("vpf"), proj: (c) => `=${c.prev}12*(1+${c.col}11)` },
      { key: "visits", label: "Outpatient visits", unit: "000s", fmt: FMT.mm, hist: hl("visits"), proj: (c) => `=${c.col}9*${c.col}12` },
      { key: "mix", label: "Inpatient admission mix", unit: "%", fmt: FMT.pct, hist: hl("mix"), proj: (c) => `=${A("mix", c.col)}` },
      { key: "admissions", label: "Inpatient admissions", unit: "000s", fmt: FMT.mm, hist: hl("admissions"), proj: (c) => `=${c.col}13*${c.col}14` },
      { type: "section", label: "Pricing & reimbursement" },
      { key: "opRate", label: "Outpatient rate change (incl. scenario)", unit: "%", fmt: FMT.pct, hist: hl("opRate"), proj: (c) => `=${A("opRate", c.col)}+${r("SC", "reimbAdj", "F", true)}` },
      { key: "revPerVisit", label: "Revenue per outpatient visit", unit: "$", fmt: FMT.usd, hist: hl("revPerVisit"), proj: (c) => `=${c.prev}18*(1+${c.col}17)` },
      { key: "ipRate", label: "Inpatient rate change (incl. scenario)", unit: "%", fmt: FMT.pct, hist: hl("ipRate"), proj: (c) => `=${A("ipRate", c.col)}+${r("SC", "reimbAdj", "F", true)}` },
      { key: "revPerAdm", label: "Revenue per inpatient admission", unit: "$000s", fmt: FMT.num2, hist: hl("revPerAdm"), proj: (c) => `=${c.prev}20*(1+${c.col}19)` },
      { type: "section", label: "Revenue" },
      { key: "grossOp", label: "Gross outpatient revenue", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}13*${c.col}18/1000` },
      { key: "grossIp", label: "Gross inpatient revenue", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}15*${c.col}20` },
      { key: "gross", label: "Gross patient revenue", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=SUM(${c.col}22:${c.col}23)` },
      { key: "collect", label: "Collection rate", unit: "%", fmt: FMT.pct, hist: hl("collect"), proj: (c) => `=${A("collect", c.col)}` },
      { key: "netRev", label: "Net revenue", unit: "$mm", fmt: FMT.mm, total: true, hist: hl("rev"), proj: (c) => `=${c.col}24*${c.col}25` },
      { key: "revGrowth", label: "Net revenue growth", unit: "%", fmt: FMT.pct, hist: (c) => (c.i === 0 ? null : `=${c.col}26/${c.prev}26-1`), proj: (c) => `=${c.col}26/${c.prev}26-1` },
    ],
  };

  const om: SheetDef = {
    key: "OM",
    name: "Operating Model",
    rows: [
      { type: "title", label: "Operating Model — Labor, Operating Costs, EBITDA and Capex" },
      { type: "subtitle", label: "$ in millions unless noted." },
      { type: "blank" },
      { type: "header", label: "Line item" },
      { key: "rev", label: "Net revenue", unit: "$mm", fmt: FMT.mm, bold: true, hist: hl("rev"), proj: (c) => `=${r("RB", "netRev", c.col)}` },
      { type: "section", label: "Labor" },
      { key: "fte", label: "Clinical FTEs", unit: "#", fmt: FMT.int, hist: hl("fte"), proj: (c) => `=${r("RB", "avgFac", c.col)}*${A("fte", c.col)}` },
      { key: "wage", label: "Wage inflation (incl. scenario)", unit: "%", fmt: FMT.pct, hist: hl("wage"), proj: (c) => `=${A("wage", c.col)}+${r("SC", "wageAdj", "F", true)}` },
      { key: "costPerFte", label: "Average cost per FTE", unit: "$000s", fmt: FMT.num2, hist: hl("costPerFte"), proj: (c) => `=${c.prev}9*(1+${c.col}8)` },
      { key: "salaries", label: "Salaries & benefits", unit: "$mm", fmt: FMT.mm, hist: hl("salaries"), proj: (c) => `=${c.col}7*${c.col}9/1000` },
      { key: "salPct", label: "Salaries & benefits (% of revenue)", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}10/${c.col}5`, proj: (c) => `=${c.col}10/${c.col}5` },
      { type: "section", label: "Other operating costs" },
      { key: "supplies", label: "Supplies", unit: "$mm", fmt: FMT.mm, hist: hl("supplies"), proj: (c) => `=${c.col}5*${A("supplies", c.col)}` },
      { key: "other", label: "Other operating expenses", unit: "$mm", fmt: FMT.mm, hist: hl("other"), proj: (c) => `=${c.col}5*${A("other", c.col)}` },
      { key: "corp", label: "Corporate overhead", unit: "$mm", fmt: FMT.mm, hist: hl("corp"), proj: (c) => `=${c.col}5*${A("corp", c.col)}` },
      { key: "opex", label: "Total operating costs", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}10+SUM(${c.col}13:${c.col}15)`, proj: (c) => `=${c.col}10+SUM(${c.col}13:${c.col}15)` },
      { key: "ebitda", label: "EBITDA", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}5-${c.col}16`, proj: (c) => `=${c.col}5-${c.col}16` },
      { key: "margin", label: "EBITDA margin", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}17/${c.col}5`, proj: (c) => `=${c.col}17/${c.col}5` },
      { key: "da", label: "Depreciation & amortization", unit: "$mm", fmt: FMT.mm, hist: hl("da"), proj: (c) => `=${c.col}5*${A("da", c.col)}` },
      { key: "ebit", label: "EBIT", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}17-${c.col}19`, proj: (c) => `=${c.col}17-${c.col}19` },
      { type: "section", label: "Capital expenditures" },
      { key: "mcapex", label: "Maintenance capex", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}5*${A("mcapex", c.col)}` },
      { key: "gcapex", label: "New facility capex", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${r("RB", "openings", c.col)}*${A("capexNew", c.col)}` },
      { key: "capex", label: "Total capital expenditures", unit: "$mm", fmt: FMT.mm, total: true, hist: hl("capex"), proj: (c) => `=SUM(${c.col}22:${c.col}23)` },
      { key: "capexPct", label: "Capex (% of revenue)", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}24/${c.col}5`, proj: (c) => `=${c.col}24/${c.col}5` },
    ],
  };

  const wc: SheetDef = {
    key: "WC",
    name: "Working Capital",
    rows: [
      { type: "title", label: "Working Capital Schedule" },
      { type: "subtitle", label: "$ in millions. Days-based drivers on Assumptions." },
      { type: "blank" },
      { type: "header", label: "Line item" },
      { key: "ar", label: "Accounts receivable", unit: "$mm", fmt: FMT.mm, hist: hl("ar"), proj: (c) => `=${r("OM", "rev", c.col)}*${A("dso", c.col)}/365` },
      { key: "inv", label: "Supplies inventory", unit: "$mm", fmt: FMT.mm, hist: hl("inv"), proj: (c) => `=${r("OM", "supplies", c.col)}*${A("dio", c.col)}/365` },
      { key: "ap", label: "Accounts payable", unit: "$mm", fmt: FMT.mm, hist: hl("ap"), proj: (c) => `=(${r("OM", "supplies", c.col)}+${r("OM", "other", c.col)})*${A("dpo", c.col)}/365` },
      { key: "accrued", label: "Accrued salaries & benefits", unit: "$mm", fmt: FMT.mm, hist: hl("accruedLiab"), proj: (c) => `=${r("OM", "salaries", c.col)}*${A("accrued", c.col)}` },
      { key: "nwc", label: "Net working capital", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}5+${c.col}6-${c.col}7-${c.col}8`, proj: (c) => `=${c.col}5+${c.col}6-${c.col}7-${c.col}8` },
      { key: "dNwc", label: "Increase / (decrease) in net working capital", unit: "$mm", fmt: FMT.mm, hist: (c) => (c.i === 0 ? null : `=${c.col}9-${c.prev}9`), proj: (c) => `=${c.col}9-${c.prev}9` },
      { key: "dsoCalc", label: "Implied DSO", unit: "days", fmt: FMT.num1, hist: (c) => `=${c.col}5/${r("OM", "rev", c.col)}*365`, proj: (c) => `=${c.col}5/${r("OM", "rev", c.col)}*365` },
    ],
  };

  const sheets: SheetDef[] = [assumptions, scenarios, historical, rb, om, wc];

  if (includeFull) {
    sheets.push({
      key: "D",
      name: "Debt Schedule",
      rows: [
        { type: "title", label: "Debt Schedule" },
        { type: "subtitle", label: "Interest is calculated on beginning balances to avoid circular references." },
        { type: "blank" },
        { type: "header", label: "Line item" },
        { key: "beg", label: "Debt, beginning of period", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.prev}7` },
        { key: "repay", label: "Scheduled repayment", unit: "$mm", fmt: FMT.mm, proj: (c) => `=MIN(${A("repay", c.col)},${c.col}5)` },
        { key: "end", label: "Debt, end of period", unit: "$mm", fmt: FMT.mm, total: true, hist: hl("debt"), proj: (c) => `=${c.col}5-${c.col}6` },
        { key: "rate", label: "Interest rate", unit: "%", fmt: FMT.pct2, proj: (c) => `=${A("rate", c.col)}` },
        { key: "intExp", label: "Interest expense", unit: "$mm", fmt: FMT.mm, hist: hl("intExp"), proj: (c) => `=${c.col}5*${c.col}8` },
        { type: "blank" },
        { key: "cashBeg", label: "Cash, beginning of period", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${r("BS", "cash", c.prev)}` },
        { key: "cashRate", label: "Interest income rate", unit: "%", fmt: FMT.pct2, proj: (c) => `=${A("cashRate", c.col)}` },
        { key: "intInc", label: "Interest income", unit: "$mm", fmt: FMT.mm, hist: hl("intInc"), proj: (c) => `=${c.col}11*${c.col}12` },
        { key: "lev", label: "Debt / EBITDA", unit: "x", fmt: FMT.x, hist: (c) => `=${c.col}7/${r("OM", "ebitda", c.col)}`, proj: (c) => `=${c.col}7/${r("OM", "ebitda", c.col)}` },
      ],
    });
    sheets.push({
      key: "IS",
      name: "Income Statement",
      rows: [
        { type: "title", label: "Income Statement" },
        { type: "subtitle", label: "$ in millions except per-share data." },
        { type: "blank" },
        { type: "header", label: "Line item" },
        { key: "rev", label: "Net revenue", unit: "$mm", fmt: FMT.mm, bold: true, hist: hl("rev"), proj: (c) => `=${r("RB", "netRev", c.col)}` },
        { key: "growth", label: "Growth", unit: "%", fmt: FMT.pct, hist: (c) => (c.i === 0 ? null : `=${c.col}5/${c.prev}5-1`), proj: (c) => `=${c.col}5/${c.prev}5-1` },
        { key: "salaries", label: "Salaries & benefits", unit: "$mm", fmt: FMT.mm, indent: 1, hist: hl("salaries"), proj: (c) => `=${r("OM", "salaries", c.col)}` },
        { key: "supplies", label: "Supplies", unit: "$mm", fmt: FMT.mm, indent: 1, hist: hl("supplies"), proj: (c) => `=${r("OM", "supplies", c.col)}` },
        { key: "other", label: "Other operating expenses", unit: "$mm", fmt: FMT.mm, indent: 1, hist: hl("other"), proj: (c) => `=${r("OM", "other", c.col)}` },
        { key: "corp", label: "Corporate overhead", unit: "$mm", fmt: FMT.mm, indent: 1, hist: hl("corp"), proj: (c) => `=${r("OM", "corp", c.col)}` },
        { key: "ebitda", label: "EBITDA", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}5-SUM(${c.col}7:${c.col}10)`, proj: (c) => `=${c.col}5-SUM(${c.col}7:${c.col}10)` },
        { key: "ebitdaM", label: "EBITDA margin", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}11/${c.col}5`, proj: (c) => `=${c.col}11/${c.col}5` },
        { key: "da", label: "Depreciation & amortization", unit: "$mm", fmt: FMT.mm, hist: hl("da"), proj: (c) => `=${r("OM", "da", c.col)}` },
        { key: "ebit", label: "EBIT", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}11-${c.col}13`, proj: (c) => `=${c.col}11-${c.col}13` },
        { key: "ebitM", label: "EBIT margin", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}14/${c.col}5`, proj: (c) => `=${c.col}14/${c.col}5` },
        { key: "intExp", label: "Interest expense", unit: "$mm", fmt: FMT.mm, hist: hl("intExp"), proj: (c) => `=${r("D", "intExp", c.col)}` },
        { key: "intInc", label: "Interest income", unit: "$mm", fmt: FMT.mm, hist: hl("intInc"), proj: (c) => `=${r("D", "intInc", c.col)}` },
        { key: "ebt", label: "Pretax income", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}14-${c.col}16+${c.col}17`, proj: (c) => `=${c.col}14-${c.col}16+${c.col}17` },
        { key: "taxes", label: "Income tax expense", unit: "$mm", fmt: FMT.mm, hist: hl("taxes"), proj: (c) => `=MAX(0,${c.col}18)*${A("tax", c.col)}` },
        { key: "ni", label: "Net income", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}18-${c.col}19`, proj: (c) => `=${c.col}18-${c.col}19` },
        { key: "niM", label: "Net margin", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}20/${c.col}5`, proj: (c) => `=${c.col}20/${c.col}5` },
        { key: "shares", label: "Diluted shares outstanding", unit: "mm", fmt: FMT.num2, hist: hl("shares"), proj: (c) => `=${c.prev}22-${A("buyback", c.col)}/${A("repoPrice", c.col)}` },
        { key: "eps", label: "Diluted EPS", unit: "$", fmt: FMT.usd, total: true, hist: (c) => `=${c.col}20/${c.col}22`, proj: (c) => `=${c.col}20/${c.col}22` },
        { key: "epsG", label: "EPS growth", unit: "%", fmt: FMT.pct, hist: (c) => (c.i === 0 ? null : `=${c.col}23/${c.prev}23-1`), proj: (c) => `=${c.col}23/${c.prev}23-1` },
      ],
    });
    sheets.push({
      key: "CF",
      name: "Cash Flow Statement",
      rows: [
        { type: "title", label: "Cash Flow Statement" },
        { type: "subtitle", label: "$ in millions. Indirect method. Ending cash links to the balance sheet." },
        { type: "blank" },
        { type: "header", label: "Line item" },
        { key: "ni", label: "Net income", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${r("IS", "ni", c.col)}` },
        { key: "da", label: "Depreciation & amortization", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${r("OM", "da", c.col)}` },
        { key: "dNwc", label: "(Increase) / decrease in net working capital", unit: "$mm", fmt: FMT.mm, proj: (c) => `=-${r("WC", "dNwc", c.col)}` },
        { key: "cfo", label: "Cash flow from operations", unit: "$mm", fmt: FMT.mm, total: true, hist: hl("cfo"), proj: (c) => `=SUM(${c.col}5:${c.col}7)` },
        { key: "capex", label: "Capital expenditures", unit: "$mm", fmt: FMT.mm, hist: (c) => `=-${r("H", "capex", c.col)}`, proj: (c) => `=-${r("OM", "capex", c.col)}` },
        { key: "cfi", label: "Cash flow from investing", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}9`, proj: (c) => `=${c.col}9` },
        { key: "repay", label: "Debt repayment", unit: "$mm", fmt: FMT.mm, hist: (c) => `=-${r("H", "repay", c.col)}`, proj: (c) => `=-${r("D", "repay", c.col)}` },
        { key: "buyback", label: "Share repurchases", unit: "$mm", fmt: FMT.mm, hist: (c) => `=-${r("H", "buyback", c.col)}`, proj: (c) => `=-${A("buyback", c.col)}` },
        { key: "div", label: "Dividends paid", unit: "$mm", fmt: FMT.mm, hist: (c) => `=-${r("H", "dividends", c.col)}`, proj: (c) => `=-${A("dividends", c.col)}` },
        { key: "cff", label: "Cash flow from financing", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=SUM(${c.col}11:${c.col}13)`, proj: (c) => `=SUM(${c.col}11:${c.col}13)` },
        { key: "net", label: "Net change in cash", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}8+${c.col}10+${c.col}14`, proj: (c) => `=${c.col}8+${c.col}10+${c.col}14` },
        { key: "cashBeg", label: "Cash, beginning of period", unit: "$mm", fmt: FMT.mm, hist: (c) => (c.i === 0 ? null : `=${r("H", "cash", c.prev)}`), proj: (c) => `=${r("BS", "cash", c.prev)}` },
        { key: "cashEnd", label: "Cash, end of period", unit: "$mm", fmt: FMT.mm, total: true, hist: hl("cash"), proj: (c) => `=${c.col}16+${c.col}15` },
        { key: "fcf", label: "Free cash flow (CFO less capex)", unit: "$mm", fmt: FMT.mm, bold: true, hist: (c) => `=${c.col}8+${c.col}9`, proj: (c) => `=${c.col}8+${c.col}9` },
        { key: "fcfM", label: "Free cash flow margin", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}18/${r("IS", "rev", c.col)}`, proj: (c) => `=${c.col}18/${r("IS", "rev", c.col)}` },
      ],
    });
    sheets.push({
      key: "BS",
      name: "Balance Sheet",
      rows: [
        { type: "title", label: "Balance Sheet" },
        { type: "subtitle", label: "$ in millions. Cash is the output of the cash flow statement; the balance check must equal zero." },
        { type: "blank" },
        { type: "header", label: "Line item" },
        { key: "cash", label: "Cash & equivalents", unit: "$mm", fmt: FMT.mm, hist: hl("cash"), proj: (c) => `=${r("CF", "cashEnd", c.col)}` },
        { key: "ar", label: "Accounts receivable", unit: "$mm", fmt: FMT.mm, hist: hl("ar"), proj: (c) => `=${r("WC", "ar", c.col)}` },
        { key: "inv", label: "Supplies inventory", unit: "$mm", fmt: FMT.mm, hist: hl("inv"), proj: (c) => `=${r("WC", "inv", c.col)}` },
        { key: "oca", label: "Other current assets", unit: "$mm", fmt: FMT.mm, hist: hl("otherCA"), proj: (c) => `=${c.prev}8` },
        { key: "tca", label: "Total current assets", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=SUM(${c.col}5:${c.col}8)`, proj: (c) => `=SUM(${c.col}5:${c.col}8)` },
        { key: "ppe", label: "PP&E, net", unit: "$mm", fmt: FMT.mm, hist: hl("ppe"), proj: (c) => `=${c.prev}10+${r("OM", "capex", c.col)}-${r("OM", "da", c.col)}` },
        { key: "gw", label: "Goodwill & intangibles", unit: "$mm", fmt: FMT.mm, hist: hl("goodwill"), proj: (c) => `=${c.prev}11` },
        { key: "ta", label: "Total assets", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}9+${c.col}10+${c.col}11`, proj: (c) => `=${c.col}9+${c.col}10+${c.col}11` },
        { type: "blank" },
        { key: "ap", label: "Accounts payable", unit: "$mm", fmt: FMT.mm, hist: hl("ap"), proj: (c) => `=${r("WC", "ap", c.col)}` },
        { key: "acc", label: "Accrued salaries & benefits", unit: "$mm", fmt: FMT.mm, hist: hl("accruedLiab"), proj: (c) => `=${r("WC", "accrued", c.col)}` },
        { key: "ocl", label: "Other current liabilities", unit: "$mm", fmt: FMT.mm, hist: hl("otherCL"), proj: (c) => `=${c.prev}16` },
        { key: "tcl", label: "Total current liabilities", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=SUM(${c.col}14:${c.col}16)`, proj: (c) => `=SUM(${c.col}14:${c.col}16)` },
        { key: "debt", label: "Long-term debt", unit: "$mm", fmt: FMT.mm, hist: hl("debt"), proj: (c) => `=${r("D", "end", c.col)}` },
        { key: "oltl", label: "Other long-term liabilities", unit: "$mm", fmt: FMT.mm, hist: hl("otherLTL"), proj: (c) => `=${c.prev}19` },
        { key: "tl", label: "Total liabilities", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}17+${c.col}18+${c.col}19`, proj: (c) => `=${c.col}17+${c.col}18+${c.col}19` },
        { key: "eq", label: "Shareholders' equity", unit: "$mm", fmt: FMT.mm, hist: hl("equity"), proj: (c) => `=${c.prev}21+${r("IS", "ni", c.col)}-${A("dividends", c.col)}-${A("buyback", c.col)}` },
        { key: "tle", label: "Total liabilities & equity", unit: "$mm", fmt: FMT.mm, total: true, hist: (c) => `=${c.col}20+${c.col}21`, proj: (c) => `=${c.col}20+${c.col}21` },
        { key: "check", label: "Balance check (should be zero)", unit: "$mm", fmt: FMT.mm, hist: (c) => `=ROUND(${c.col}12-${c.col}22,3)`, proj: (c) => `=ROUND(${c.col}12-${c.col}22,3)` },
      ],
    });
  }

  // DCF: in the healthcare variant there is no IS/BS, so link to Operating Model and Historical directly
  const dcfRows: RowDef[] = [
    { type: "title", label: "Discounted Cash Flow Valuation" },
    { type: "subtitle", label: "Unlevered free cash flow discounted at WACC (end-of-year convention). Terminal value by perpetuity growth and by exit multiple." },
    { type: "blank" },
    { type: "header", label: "Line item" },
    { key: "ebitda", label: "EBITDA", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${r("OM", "ebitda", c.col)}` },
    { key: "da", label: "Depreciation & amortization", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${r("OM", "da", c.col)}` },
    { key: "ebit", label: "EBIT", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}5-${c.col}6` },
    { key: "tax", label: "Tax rate", unit: "%", fmt: FMT.pct, proj: (c) => `=${A("tax", c.col)}` },
    { key: "nopat", label: "NOPAT", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}7*(1-${c.col}8)` },
    { key: "plusDa", label: "Plus: D&A", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}6` },
    { key: "capex", label: "Less: capital expenditures", unit: "$mm", fmt: FMT.mm, proj: (c) => `=-${r("OM", "capex", c.col)}` },
    { key: "dNwc", label: "Less: increase in net working capital", unit: "$mm", fmt: FMT.mm, proj: (c) => `=-${r("WC", "dNwc", c.col)}` },
    { key: "ufcf", label: "Unlevered free cash flow", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=${c.col}9+${c.col}10+${c.col}11+${c.col}12` },
    { key: "period", label: "Discount period", unit: "yrs", fmt: FMT.num1, proj: (c) => (c.i === 0 ? "=1" : `=${c.prev}14+1`) },
    { key: "df", label: "Discount factor", unit: "x", fmt: '0.0000', proj: (c) => `=1/(1+WACC)^${c.col}14` },
    { key: "pv", label: "Present value of UFCF", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}13*${c.col}15` },
    { type: "section", label: "Valuation summary" },
    { key: "sumPv", label: "Sum of PV of forecast UFCF", unit: "$mm", fmt: FMT.mm, single: () => "=SUM(F16:J16)" },
    { key: "tvPerp", label: "Terminal value — perpetuity growth", unit: "$mm", fmt: FMT.mm, single: () => "=IF(WACC>Terminal_Growth,J13*(1+Terminal_Growth)/(WACC-Terminal_Growth),NA())" },
    { key: "pvTvPerp", label: "PV of terminal value — perpetuity", unit: "$mm", fmt: FMT.mm, single: () => "=C19*J15" },
    { key: "evPerp", label: "Enterprise value — perpetuity method", unit: "$mm", fmt: FMT.mm, total: true, single: () => "=C18+C20" },
    { key: "tvExit", label: "Terminal value — exit multiple", unit: "$mm", fmt: FMT.mm, single: () => "=J5*Exit_Multiple" },
    { key: "pvTvExit", label: "PV of terminal value — exit multiple", unit: "$mm", fmt: FMT.mm, single: () => "=C22*J15" },
    { key: "evExit", label: "Enterprise value — exit multiple method", unit: "$mm", fmt: FMT.mm, total: true, single: () => "=C18+C23" },
    { key: "netDebt", label: "Net debt (FY2025A)", unit: "$mm", fmt: FMT.mm, name: "Net_Debt", single: () => `=${B.r("H", "debt", "E")}-${B.r("H", "cash", "E")}` },
    { key: "shares", label: "Diluted shares outstanding (FY2025A)", unit: "mm", fmt: FMT.num2, name: "Diluted_Shares", single: () => `=${B.r("H", "shares", "E")}` },
    { key: "pxPerp", label: "Implied share price — perpetuity method", unit: "$", fmt: FMT.usd, single: () => "=(C21-C25)/C26" },
    { key: "pxExit", label: "Implied share price — exit multiple method", unit: "$", fmt: FMT.usd, single: () => "=(C24-C25)/C26" },
    { key: "impExit", label: "Implied exit multiple (perpetuity TV / FY2030E EBITDA)", unit: "x", fmt: FMT.x, single: () => "=C19/J5" },
    { key: "impG", label: "Implied perpetuity growth (exit multiple TV)", unit: "%", fmt: FMT.pct2, single: () => "=(C22*WACC-J13)/(C22+J13)" },
    { key: "tvShare", label: "Terminal value share of EV (perpetuity)", unit: "%", fmt: FMT.pct, single: () => "=C20/C21" },
    { type: "section", label: "Price target" },
    { key: "ev", label: "Enterprise value (weighted)", unit: "$mm", fmt: FMT.mm, name: "Enterprise_Value", single: () => "=Perpetuity_Weight*C21+(1-Perpetuity_Weight)*C24" },
    { key: "equity", label: "Equity value", unit: "$mm", fmt: FMT.mm, name: "Equity_Value", single: () => "=C33-Net_Debt" },
    { key: "price", label: "Implied share price (price target)", unit: "$", fmt: FMT.usd, total: true, name: "Share_Price", single: () => "=C34/Diluted_Shares" },
    { key: "upside", label: "Implied upside / (downside) vs current price", unit: "%", fmt: FMT.pct, name: "Upside", single: () => "=C35/Current_Price-1" },
  ];
  sheets.push({ key: "DCF", name: "DCF Valuation", histCols: [], rows: dcfRows });

  if (includeFull) {
    const peers = [
      { name: "Crestline Hospital Group (fictional)", t: "SYN.CRS", px: 61.4, sh: 142.0, nd: 3950, rev: 9850, ebitda: 1610, ntm: 1720, eps: 4.35 },
      { name: "Bayview Health Systems (fictional)", t: "SYN.BAY", px: 38.2, sh: 96.5, nd: 1480, rev: 4120, ebitda: 590, ntm: 640, eps: 2.48 },
      { name: "Summit Regional Care (fictional)", t: "SYN.SUM", px: 74.9, sh: 58.3, nd: 1210, rev: 3870, ebitda: 655, ntm: 702, eps: 5.62 },
      { name: "Lakeshore Medical Holdings (fictional)", t: "SYN.LAK", px: 22.7, sh: 210.0, nd: 2890, rev: 6230, ebitda: 840, ntm: 878, eps: 1.41 },
      { name: "Pinecrest Health Network (fictional)", t: "SYN.PIN", px: 103.5, sh: 41.2, nd: 980, rev: 3340, ebitda: 612, ntm: 668, eps: 7.9 },
    ];
    const pr = (p: (typeof peers)[number], i: number): RowDef => {
      const n = 6 + i;
      return {
        key: `peer${i}`,
        label: p.name,
        cells: {
          B: p.t,
          C: p.px,
          D: p.sh,
          E: `=C${n}*D${n}`,
          F: p.nd,
          G: `=E${n}+F${n}`,
          H: p.rev,
          I: p.ebitda,
          J: p.ntm,
          K: p.eps,
          L: `=G${n}/H${n}`,
          M: `=G${n}/I${n}`,
          N: `=G${n}/J${n}`,
          O: `=C${n}/K${n}`,
          P: `=I${n}/H${n}`,
        },
        cellFmt: { C: FMT.usd, D: FMT.num1, E: FMT.mm, F: FMT.mm, G: FMT.mm, H: FMT.mm, I: FMT.mm, J: FMT.mm, K: FMT.usd, L: FMT.x, M: FMT.x, N: FMT.x, O: FMT.x, P: FMT.pct },
      };
    };
    const statRow = (key: string, label: string, fn: string): RowDef => ({
      key,
      label,
      bold: true,
      cells: Object.fromEntries(["L", "M", "N", "O", "P"].map((c) => [c, `=${fn}(${c}6:${c}10)`])),
      cellFmt: { L: FMT.x, M: FMT.x, N: FMT.x, O: FMT.x, P: FMT.pct },
    });
    sheets.push({
      key: "CO",
      name: "Trading Comparables",
      histCols: [],
      projCols: [],
      freeze: { x: 2, y: 5 },
      widths: { A: 40, B: 10, C: 10, D: 10, E: 11, F: 10, G: 11, H: 10, I: 10, J: 10, K: 10, L: 10, M: 10, N: 10, O: 10, P: 10 },
      rows: [
        { type: "title", label: "Trading Comparables — Healthcare Services (fictional peer set)" },
        { type: "subtitle", label: "SYNTHETIC market data for fictional companies. $ in millions except per-share. NTM = next twelve months (analyst-entered, not consensus)." },
        { type: "blank" },
        { type: "blank" },
        {
          type: "header",
          label: "Company",
          unit: "Ticker",
          cells: { C: "Price ($)", D: "Dil. shares", E: "Market cap", F: "Net debt", G: "EV", H: "LTM revenue", I: "LTM EBITDA", J: "NTM EBITDA", K: "NTM EPS ($)", L: "EV/LTM Rev", M: "EV/LTM EBITDA", N: "EV/NTM EBITDA", O: "NTM P/E", P: "EBITDA margin" },
        },
        ...peers.map(pr),
        { type: "blank" },
        statRow("mean", "Mean", "AVERAGE"),
        statRow("median", "Median", "MEDIAN"),
        statRow("high", "High", "MAX"),
        statRow("low", "Low", "MIN"),
        { type: "blank" },
        { type: "section", label: "Implied valuation — Meridian (EV / NTM EBITDA)" },
        { key: "mEbitda", label: "Meridian FY2026E EBITDA", unit: "$mm", fmt: FMT.mm, cells: { C: "='Income Statement'!F11" } },
        { key: "mult", label: "Multiple applied (low / median / high)", unit: "x", fmt: FMT.x, cells: { C: "=N15", D: "=N13", E: "=N14" } },
        { key: "impEv", label: "Implied enterprise value", unit: "$mm", fmt: FMT.mm, cells: { C: "=$C18*C19", D: "=$C18*D19", E: "=$C18*E19" } },
        { key: "impEq", label: "Implied equity value", unit: "$mm", fmt: FMT.mm, cells: { C: "=C20-Net_Debt", D: "=D20-Net_Debt", E: "=E20-Net_Debt" } },
        { key: "impPx", label: "Implied share price", unit: "$", fmt: FMT.usd, total: true, cells: { C: "=C21/Diluted_Shares", D: "=D21/Diluted_Shares", E: "=E21/Diluted_Shares" } },
      ],
    });
  }

  const senseRows: RowDef[] = [
    { type: "title", label: "Sensitivity Analysis — Implied Share Price ($)" },
    { type: "subtitle", label: "Formula-driven grids centred on live WACC / terminal growth / exit multiple. These are NOT native Excel What-If data tables; they recalculate normally." },
    { type: "blank" },
    { type: "section", label: "Perpetuity method: WACC (rows) × terminal growth (columns)" },
    { key: "gHead", label: "WACC \\ g", cells: { C: "=Terminal_Growth-0.005", D: "=Terminal_Growth-0.0025", E: "=Terminal_Growth", F: "=Terminal_Growth+0.0025", G: "=Terminal_Growth+0.005" }, fmt: FMT.pct2, bold: true },
  ];
  const ufcf = (col: string) => `'DCF Valuation'!$${col}$13`;
  const ebitda5 = () => `'DCF Valuation'!$J$5`;
  const waccOffsets = [-0.01, -0.005, 0, 0.005, 0.01];
  waccOffsets.forEach((off, i) => {
    const n = 6 + i;
    senseRows.push({
      key: `p${i}`,
      cells: {
        B: `=WACC${off === 0 ? "" : off > 0 ? `+${off}` : off}`,
        ...Object.fromEntries(
          ["C", "D", "E", "F", "G"].map((c) => [
            c,
            `=IF($B${n}>${c}$5,(NPV($B${n},${ufcf("F")}:${ufcf("J").split("!")[1]})+${ufcf("J")}*(1+${c}$5)/($B${n}-${c}$5)/(1+$B${n})^5-Net_Debt)/Diluted_Shares,NA())`,
          ]),
        ),
      },
      cellFmt: { B: FMT.pct2, C: FMT.usd, D: FMT.usd, E: FMT.usd, F: FMT.usd, G: FMT.usd },
    });
  });
  senseRows.push({ type: "blank" });
  senseRows.push({ type: "section", label: "Exit multiple method: WACC (rows) × exit EV/EBITDA multiple (columns)" });
  senseRows.push({ key: "mHead", label: "WACC \\ multiple", cells: { C: "=Exit_Multiple-2", D: "=Exit_Multiple-1", E: "=Exit_Multiple", F: "=Exit_Multiple+1", G: "=Exit_Multiple+2" }, fmt: FMT.x, bold: true });
  waccOffsets.forEach((off, i) => {
    const n = 14 + i;
    senseRows.push({
      key: `m${i}`,
      cells: {
        B: `=WACC${off === 0 ? "" : off > 0 ? `+${off}` : off}`,
        ...Object.fromEntries(
          ["C", "D", "E", "F", "G"].map((c) => [c, `=(NPV($B${n},${ufcf("F")}:${ufcf("J").split("!")[1]})+${ebitda5()}*${c}$13/(1+$B${n})^5-Net_Debt)/Diluted_Shares`]),
        ),
      },
      cellFmt: { B: FMT.pct2, C: FMT.usd, D: FMT.usd, E: FMT.usd, F: FMT.usd, G: FMT.usd },
    });
  });
  sheets.push({ key: "SE", name: "Sensitivity", histCols: [], projCols: [], widths: { A: 22, B: 11, C: 12, D: 12, E: 12, F: 12, G: 12 }, freeze: { x: 0, y: 0 }, rows: senseRows });

  if (includeFull) {
    sheets.push({
      key: "O",
      name: "Output Summary",
      tab: "FF1F3864",
      rows: [
        { type: "title", label: `${COMPANY} (Fictional) — Output Summary` },
        { type: "subtitle", label: "All outputs are formulas linked to the operating model. SYNTHETIC data." },
        { type: "blank" },
        { type: "header", label: "Metric" },
        { type: "section", label: "Valuation" },
        { key: "px", label: "Price target (implied share price)", unit: "$", fmt: FMT.usd, bold: true, single: () => "=Share_Price" },
        { key: "cur", label: "Current share price (illustrative)", unit: "$", fmt: FMT.usd, single: () => "=Current_Price" },
        { key: "up", label: "Implied upside / (downside)", unit: "%", fmt: FMT.pct, single: () => "=Upside" },
        { key: "ev", label: "Enterprise value", unit: "$mm", fmt: FMT.mm, single: () => "=Enterprise_Value" },
        { key: "eq", label: "Equity value", unit: "$mm", fmt: FMT.mm, single: () => "=Equity_Value" },
        { key: "case", label: "Active scenario", single: () => "=Assumptions!C7" },
        { type: "section", label: "Financial summary" },
        { key: "rev", label: "Net revenue", unit: "$mm", fmt: FMT.mm, hist: (c) => `=${B.r("IS", "rev", c.col)}`, proj: (c) => `=${B.r("IS", "rev", c.col)}` },
        { key: "revG", label: "Revenue growth", unit: "%", fmt: FMT.pct, hist: (c) => (c.i === 0 ? null : `=${c.col}13/${c.prev}13-1`), proj: (c) => `=${c.col}13/${c.prev}13-1` },
        { key: "ebitda", label: "EBITDA", unit: "$mm", fmt: FMT.mm, hist: (c) => `=${B.r("IS", "ebitda", c.col)}`, proj: (c) => `=${B.r("IS", "ebitda", c.col)}` },
        { key: "ebitdaM", label: "EBITDA margin", unit: "%", fmt: FMT.pct, hist: (c) => `=${c.col}15/${c.col}13`, proj: (c) => `=${c.col}15/${c.col}13` },
        { key: "eps", label: "Diluted EPS", unit: "$", fmt: FMT.usd, hist: (c) => `=${B.r("IS", "eps", c.col)}`, proj: (c) => `=${B.r("IS", "eps", c.col)}` },
        { key: "ufcf", label: "Unlevered free cash flow", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${B.r("DCF", "ufcf", c.col)}` },
        { key: "fcf", label: "Free cash flow (CFO less capex)", unit: "$mm", fmt: FMT.mm, hist: (c) => `=${B.r("CF", "fcf", c.col)}`, proj: (c) => `=${B.r("CF", "fcf", c.col)}` },
        { key: "nd", label: "Net debt", unit: "$mm", fmt: FMT.mm, hist: (c) => `=${B.r("BS", "debt", c.col)}-${B.r("BS", "cash", c.col)}`, proj: (c) => `=${B.r("BS", "debt", c.col)}-${B.r("BS", "cash", c.col)}` },
        { key: "lev", label: "Net debt / EBITDA", unit: "x", fmt: FMT.x, hist: (c) => `=${c.col}20/${c.col}15`, proj: (c) => `=${c.col}20/${c.col}15` },
        { key: "check", label: "Balance sheet check", unit: "$mm", fmt: FMT.mm, hist: (c) => `=${B.r("BS", "check", c.col)}`, proj: (c) => `=${B.r("BS", "check", c.col)}` },
        { type: "section", label: "Valuation football field (implied share price, $)" },
        { key: "ffHead", label: "Method", cells: { C: "Low", D: "High" }, bold: true },
        { key: "ffPerp", label: "DCF — perpetuity (WACC ±0.5%, g ±0.25%)", fmt: FMT.usd, cells: { C: "=MIN(Sensitivity!D7:F9)", D: "=MAX(Sensitivity!D7:F9)" } },
        { key: "ffExit", label: "DCF — exit multiple (WACC ±0.5%, ±1.0x)", fmt: FMT.usd, cells: { C: "=MIN(Sensitivity!D15:F17)", D: "=MAX(Sensitivity!D15:F17)" } },
        { key: "ffComps", label: "Trading comps — EV / NTM EBITDA (low–high)", fmt: FMT.usd, cells: { C: "='Trading Comparables'!C22", D: "='Trading Comparables'!E22" } },
      ],
    });
    sheets.push({
      key: "SRC",
      name: "Sources",
      histCols: [],
      projCols: [],
      rows: [
        { type: "title", label: "Sources & Methodology" },
        { type: "blank" },
        { type: "note", label: "This workbook was generated by scripts/generate-sample-models.ts in the Equity Tracker repository." },
        { type: "note", label: `${COMPANY} and every peer company in this workbook are FICTIONAL. All financial data, market prices and KPIs are SYNTHETIC.` },
        { type: "note", label: "Historical columns (FY2023A–FY2025A) are synthetic 'reported-style' figures produced by the same driver logic with historical drivers." },
        { type: "note", label: "Formatting: blue = hardcoded input, black = formula, green = link to another worksheet. Grey shading = historical period." },
        { type: "note", label: "Valuation: UFCF = EBIT × (1 – tax) + D&A – capex – ΔNWC; end-of-year discounting at WACC; TV by perpetuity growth (requires WACC > g) and by exit multiple." },
        { type: "note", label: "Interest is calculated on beginning-of-period balances, so the model has no circular references." },
        { type: "note", label: "Sensitivity grids are formula-driven, not Excel What-If data tables." },
      ],
    });
  }

  // cover first
  const cover: SheetDef = {
    key: "CV",
    name: "Cover",
    histCols: [],
    projCols: [],
    freeze: { x: 0, y: 0 },
    widths: { A: 60, B: 30 },
    rows: [
      { type: "title", label: variant === "master" ? `${COMPANY} — Master Demonstration Model` : `${COMPANY} — Healthcare Operating Model` },
      { type: "note", label: "FICTIONAL company · SYNTHETIC data · For Equity Tracker demonstrations only. Not investment advice." },
      { type: "blank" },
      { label: "Ticker (synthetic)", cells: { B: TICKER } },
      { label: "Units", cells: { B: "$ in millions unless noted" } },
      { label: "Historical periods", cells: { B: "FY2023A – FY2025A" } },
      { label: "Forecast periods", cells: { B: "FY2026E – FY2030E" } },
      { label: "Active scenario", cells: { B: "=Assumptions!C7" } },
      { label: "Price target ($)", cells: { B: "=Share_Price" }, cellFmt: { B: FMT.usd } },
      { type: "blank" },
      { type: "section", label: "Colour legend" },
      { label: "Hardcoded input", cells: { B: 1 } },
      { label: "Formula", cells: { B: "=B12*1" } },
      { label: "Link to another worksheet", cells: { B: "=Assumptions!C6" } },
      { type: "blank" },
      { type: "section", label: "Contents" },
      ...sheets.map((s) => ({ label: s.name, cells: {} })),
    ],
  };
  const all = [cover, ...sheets];
  B = new ModelBuilder(all);
  return { defs: all, builder: B };
}

export async function buildMeridianWorkbook(variant: MeridianVariant) {
  const { defs, builder } = meridianSheets(variant);
  return { defs, wb: await builder.build() };
}

export { HIST, PROJ };
