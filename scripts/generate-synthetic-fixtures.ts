/**
 * Generates SYNTHETIC demonstration fixtures for FICTIONAL companies (tickers prefixed "SYN.").
 *   npm run generate:fixtures      (run after generate:models)
 * Nothing in this output is real market or company data.
 */
import fs from "node:fs";
import path from "node:path";
import expected from "../fixtures/synthetic/expected_calculations.json";
import { historicals } from "./models/meridian";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "fixtures/synthetic");
const PUB = path.join(ROOT, "public/data");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(PUB, { recursive: true });
const write = (name: string, data: unknown, pub = true) => {
  const s = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  fs.writeFileSync(path.join(OUT, name), s);
  if (pub) fs.writeFileSync(path.join(PUB, name), s);
};
const NOTICE = "SYNTHETIC demonstration data for FICTIONAL companies. Not real market or company data.";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (rnd: () => number) => Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());

const companies = [
  { ticker: "SYN.MHP", name: "Meridian Health Partners, Inc.", sector: "Healthcare", industry: "Healthcare Facilities", description: "Fictional operator of 130 community hospitals and outpatient facilities. Revenue is driven by facility count, visits per facility, inpatient mix and reimbursement rates.", lastPrice: 58.0, shares: 84.94, drift: 0.09, vol: 0.27, beta: 1.0, dividendQuarterly: 0.09, seed: 11, hasModel: true },
  { ticker: "SYN.CRS", name: "Crestline Hospital Group", sector: "Healthcare", industry: "Healthcare Facilities", description: "Fictional large-cap acute-care hospital operator.", lastPrice: 61.4, shares: 142.0, drift: 0.07, vol: 0.24, beta: 0.95, dividendQuarterly: 0.15, seed: 12 },
  { ticker: "SYN.BAY", name: "Bayview Health Systems", sector: "Healthcare", industry: "Healthcare Facilities", description: "Fictional regional health system with a large Medicaid mix.", lastPrice: 38.2, shares: 96.5, drift: 0.03, vol: 0.33, beta: 1.15, dividendQuarterly: 0, seed: 13 },
  { ticker: "SYN.SUM", name: "Summit Regional Care", sector: "Healthcare", industry: "Healthcare Facilities", description: "Fictional ambulatory surgery and specialty hospital operator.", lastPrice: 74.9, shares: 58.3, drift: 0.12, vol: 0.29, beta: 1.05, dividendQuarterly: 0, seed: 14 },
  { ticker: "SYN.LAK", name: "Lakeshore Medical Holdings", sector: "Healthcare", industry: "Healthcare Facilities", description: "Fictional levered operator undergoing portfolio divestitures.", lastPrice: 22.7, shares: 210.0, drift: -0.02, vol: 0.41, beta: 1.35, dividendQuarterly: 0, seed: 15 },
  { ticker: "SYN.PIN", name: "Pinecrest Health Network", sector: "Healthcare", industry: "Healthcare Facilities", description: "Fictional behavioural-health and post-acute provider.", lastPrice: 103.5, shares: 41.2, drift: 0.1, vol: 0.26, beta: 0.9, dividendQuarterly: 0.2, seed: 16 },
  { ticker: "SYN.IDX", name: "Synthetic Broad Market Index", sector: "Benchmark", industry: "Index", description: "Fictional benchmark index used for relative-performance demonstrations.", lastPrice: 5120, shares: 0, drift: 0.085, vol: 0.17, beta: 1, dividendQuarterly: 0, seed: 21, benchmark: true },
  { ticker: "SYN.HCX", name: "Synthetic Healthcare Sector Index", sector: "Benchmark", industry: "Index", description: "Fictional healthcare sector benchmark.", lastPrice: 1460, shares: 0, drift: 0.06, vol: 0.16, beta: 0.8, dividendQuarterly: 0, seed: 22, benchmark: true },
];

// ---------- prices ----------
function tradingDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const iso = d.toISOString().slice(0, 10);
    if (iso.endsWith("-12-25") || iso.endsWith("-01-01") || iso.endsWith("-07-04")) continue;
    out.push(iso);
  }
  return out;
}
const days = tradingDays("2020-01-02", "2026-11-27");
const market = (() => {
  const rnd = mulberry32(99);
  return days.map(() => gauss(rnd) * 0.011);
})();
const rows: string[] = ["date,ticker,open,high,low,close,adj_close,volume,dividend"];
const lastByTicker: Record<string, number> = {};
for (const c of companies) {
  const rnd = mulberry32(c.seed);
  const dt = 1 / 252;
  const idio = c.vol * Math.sqrt(dt);
  let logp = 0;
  const raw: number[] = [];
  days.forEach((_, i) => {
    const shock = c.beta * market[i] + Math.sqrt(Math.max(0, idio ** 2 - (c.beta * 0.011) ** 2 * 0.3)) * gauss(rnd);
    logp += (c.drift - 0.5 * c.vol ** 2) * dt + shock;
    raw.push(Math.exp(logp));
  });
  const scale = c.lastPrice / raw[raw.length - 1];
  let cumDivFactor = 1;
  const adjFactors: number[] = new Array(days.length).fill(1);
  const divs: number[] = new Array(days.length).fill(0);
  // one dividend per quarter on the first trading day on/after the 15th of Mar/Jun/Sep/Dec
  const paid = new Set<string>();
  days.forEach((d, i) => {
    const ym = d.slice(0, 7);
    if (c.dividendQuarterly > 0 && /-(03|06|09|12)$/.test(ym) && +d.slice(8) >= 15 && !paid.has(ym)) {
      paid.add(ym);
      divs[i] = c.dividendQuarterly;
    }
  });
  // dividend-adjusted close (backward adjustment)
  for (let i = days.length - 1; i >= 0; i--) {
    adjFactors[i] = cumDivFactor;
    if (divs[i] > 0) cumDivFactor *= 1 - divs[i] / (raw[i - 1] ? raw[i - 1] * scale : raw[i] * scale);
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  days.forEach((d, i) => {
    const close = raw[i] * scale;
    const prev = i ? raw[i - 1] * scale : close;
    const open = prev * (1 + gauss(rnd) * 0.004);
    const high = Math.max(open, close) * (1 + Math.abs(gauss(rnd)) * 0.008);
    const low = Math.min(open, close) * (1 - Math.abs(gauss(rnd)) * 0.008);
    const vol = c.benchmark ? 0 : Math.round(c.shares * 1e6 * 0.006 * (0.6 + rnd() * 0.9) * (1 + Math.abs(close / prev - 1) * 25));
    rows.push(`${d},${c.ticker},${r2(open)},${r2(high)},${r2(low)},${r2(close)},${r2(close * adjFactors[i])},${vol},${divs[i] || ""}`);
  });
  lastByTicker[c.ticker] = r2(raw[raw.length - 1] * scale);
}
write("price_history.csv", `# ${NOTICE}\n` + rows.join("\n") + "\n");

write("companies.json", {
  _notice: NOTICE,
  companies: companies.map((c) => ({
    ticker: c.ticker,
    name: c.name,
    fictional: true,
    sector: c.sector,
    industry: c.industry,
    description: c.description,
    sharesOutstandingMm: c.shares || null,
    lastClose: lastByTicker[c.ticker],
    lastCloseDate: days[days.length - 1],
    currency: "USD",
    benchmark: !!c.benchmark,
    hasModel: !!c.hasModel,
    dataBasis: "synthetic",
  })),
});

// ---------- Meridian synthetic financial observations ----------
const hist = historicals();
const base = expected.master.cases.base;
const fy26 = base.years[0];
const seasonal = [0.245, 0.25, 0.25, 0.255];
type O = { company: string; metric: string; period: string; periodEnd: string; value: number; unit: string; filed: string; source: string; basis: "synthetic"; note?: string };
const obs: O[] = [];
const src = "Synthetic: Master_Demonstration_Model.xlsx (Historical Financials)";
hist.forEach((h, i) => {
  const y = 2023 + i;
  const filed = `${y + 1}-02-${String(20 + i).padStart(2, "0")}`;
  const add = (metric: string, value: number, unit: string) => obs.push({ company: "SYN.MHP", metric, period: `FY${y}`, periodEnd: `${y}-12-31`, value, unit, filed, source: src, basis: "synthetic" });
  add("revenue", h.rev * 1e6, "USD");
  add("ebitda", (h.rev - h.salaries - h.supplies - h.other - h.corp) * 1e6, "USD");
  add("ebitda_margin", (h.rev - h.salaries - h.supplies - h.other - h.corp) / h.rev, "%");
  add("net_income", h.ni * 1e6, "USD");
  add("eps_diluted", h.ni / h.shares, "USD/share");
  add("same_facility_visit_growth", h.g_sf, "%");
  add("facilities", h.facEnd, "count");
  add("inpatient_mix", h.mix, "%");
  add("cash", h.cash * 1e6, "USD");
  add("long_term_debt", h.debt * 1e6, "USD");
});
// 2025 quarters (seasonal split of FY2025 synthetic actuals) and 2026 quarters (synthetic "reported" results)
const h25 = hist[2];
const fy25Ebitda = h25.rev - h25.salaries - h25.supplies - h25.other - h25.corp;
const quarters2026 = [
  { q: 1, end: "2026-03-31", filed: "2026-05-06", revDelta: 0.004, marginDelta: 0.002, visit: 0.032 },
  { q: 2, end: "2026-06-30", filed: "2026-08-05", revDelta: -0.002, marginDelta: -0.001, visit: 0.029 },
  { q: 3, end: "2026-09-30", filed: "2026-11-04", revDelta: -0.011, marginDelta: -0.012, visit: 0.021 },
];
[1, 2, 3, 4].forEach((q, i) => {
  const end = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"][i];
  const filed = ["2025-05-07", "2025-08-06", "2025-11-05", "2026-02-22"][i];
  const rev = h25.rev * seasonal[i] * 1e6;
  const add = (metric: string, value: number, unit: string) => obs.push({ company: "SYN.MHP", metric, period: `Q${q} 2025`, periodEnd: end, value, unit, filed, source: src, basis: "synthetic" });
  add("revenue", rev, "USD");
  add("ebitda_margin", fy25Ebitda / h25.rev, "%");
  add("same_facility_visit_growth", h25.g_sf, "%");
});
const fy26Margin = fy26.ebitda / fy26.revenue;
for (const q of quarters2026) {
  const rev = fy26.revenue * seasonal[q.q - 1] * (1 + q.revDelta) * 1e6;
  const prior = obs.find((o) => o.metric === "revenue" && o.period === `Q${q.q} 2025`)!.value;
  const add = (metric: string, value: number, unit: string) => obs.push({ company: "SYN.MHP", metric, period: `Q${q.q} 2026`, periodEnd: q.end, value, unit, filed: q.filed, source: `Synthetic earnings release Q${q.q} 2026 (fictional)`, basis: "synthetic" });
  add("revenue", rev, "USD");
  add("revenue_growth_yoy", rev / prior - 1, "%");
  add("ebitda_margin", fy26Margin + q.marginDelta, "%");
  add("same_facility_visit_growth", q.visit, "%");
  add("eps_diluted", fy26.eps * seasonal[q.q - 1] * (1 + q.revDelta * 3 + q.marginDelta * 8), "USD/share");
}
write("financial_observations.json", { _notice: NOTICE, observations: obs });

write("earnings_events.json", {
  _notice: NOTICE,
  events: quarters2026.map((q) => ({ id: `mhp-q${q.q}-2026`, company: "SYN.MHP", type: "earnings_release", period: `Q${q.q} 2026`, reportDate: q.end, filed: q.filed, title: `Meridian Q${q.q} 2026 results (synthetic)`, guidance: q.q === 3 ? { metric: "revenue_growth_fy2026", previous: { low: 0.1, high: 0.115 }, current: { low: 0.09, high: 0.1 }, note: "Synthetic guidance cut" } : null })),
});

const entryDate = "2025-12-01";
const entryRow = rows.find((r) => r.startsWith(entryDate) && r.includes("SYN.MHP")) ?? rows.find((r) => r.includes("SYN.MHP") && r.slice(0, 10) >= entryDate)!;
const entryPrice = Number(entryRow.split(",")[5]);
write("investment_theses.json", {
  _notice: NOTICE,
  theses: [
    {
      id: "thesis-mhp",
      company: "SYN.MHP",
      title: "Facility expansion with reimbursement-led margin stability",
      summary: "Synthetic thesis for a fictional company: new facility openings and same-facility visit growth of ~3% drive ~10% revenue growth; reimbursement increases offset wage inflation, holding EBITDA margin near 14%.",
      status: "active",
      investmentDate: "2025-11-24",
      position: { entryDate, entryPrice, horizonMonths: 12, originalReviewDate: "2026-12-01", currentReviewDate: "2026-12-01" },
      initialPriceTarget: base.sharePrice,
      currentPriceTarget: base.sharePrice,
      marketExpectations: "Synthetic: market assumes visit growth slows to ~2% as post-pandemic demand normalises.",
      variantPerception: "Same-facility visits keep growing ~3% because new outpatient sites feed inpatient admissions.",
      risks: ["Wage inflation above reimbursement increases", "Medicaid redetermination reduces covered lives", "Facility openings delayed by permitting"],
      invalidation: "Same-facility visit growth below 2.25% for two consecutive quarters.",
      pillars: [
        { id: "mhp-p1", claim: "Same-facility visit growth ≥ 3.0%", linkedMetric: "same_facility_visit_growth", linkedCell: "Assumptions!F10", targetPeriod: "FY2026" },
        { id: "mhp-p2", claim: "EBITDA margin ≥ model forecast", linkedMetric: "ebitda_margin", linkedCell: "Operating Model!F18", targetPeriod: "FY2026" },
        { id: "mhp-p3", claim: "Revenue growth ≈ 11%", linkedMetric: "revenue_growth_yoy", linkedCell: "Income Statement!F6", targetPeriod: "FY2026" },
      ],
    },
  ],
  forecasts: [
    { id: "mhp-f1", thesisId: "thesis-mhp", pillarId: "mhp-p1", metric: "same_facility_visit_growth", label: "Same-facility visit growth", original: 0.03, current: 0.03, unit: "%", linkedCell: "Assumptions!F10" },
    { id: "mhp-f2", thesisId: "thesis-mhp", pillarId: "mhp-p2", metric: "ebitda_margin", label: "EBITDA margin", original: fy26Margin, current: fy26Margin, unit: "%", linkedCell: "Operating Model!F18" },
    { id: "mhp-f3", thesisId: "thesis-mhp", pillarId: "mhp-p3", metric: "revenue_growth_yoy", label: "Revenue growth (YoY)", original: fy26.revenue / hist[2].rev - 1, current: fy26.revenue / hist[2].rev - 1, unit: "%", linkedCell: "Income Statement!F6" },
  ],
});
write("monitoring_rules.json", {
  _notice: NOTICE,
  rules: [
    { id: "mhp-r1", name: "Visit growth > 75 bps below approved forecast", companyId: "SYN.MHP", thesisId: "thesis-mhp", assumptionId: "mhp-f1", condition: { kind: "variance", metric: "same_facility_visit_growth", against: "current", mode: "bps", op: "lt", threshold: -75, maxAgeDays: 140 }, action: "thesis_review", severity: "high", enabled: true },
    { id: "mhp-r2", name: "EBITDA margin > 100 bps below forecast", companyId: "SYN.MHP", thesisId: "thesis-mhp", assumptionId: "mhp-f2", condition: { kind: "variance", metric: "ebitda_margin", against: "current", mode: "bps", op: "lt", threshold: -100, maxAgeDays: 140 }, action: "model_review", severity: "medium", enabled: true },
    { id: "mhp-r3", name: "Revenue growth > 300 bps below forecast", companyId: "SYN.MHP", thesisId: "thesis-mhp", assumptionId: "mhp-f3", condition: { kind: "variance", metric: "revenue_growth_yoy", against: "current", mode: "bps", op: "lt", threshold: -300, maxAgeDays: 140 }, action: "thesis_review", severity: "high", enabled: true },
    { id: "mhp-r4", name: "Holding period review within 30 days", companyId: "SYN.MHP", thesisId: "thesis-mhp", condition: { kind: "date", field: "holding_period_end", op: "within_days", days: 30 }, action: "exit_review", severity: "medium", enabled: true },
    { id: "mhp-r5", name: "Price target reached (synthetic price ≤ 3 days old)", companyId: "SYN.MHP", thesisId: "thesis-mhp", condition: { kind: "price_target", op: "gte", maxStalenessDays: 3 }, action: "investment_review", severity: "medium", enabled: true },
  ],
});
write("catalysts.json", {
  _notice: NOTICE,
  catalysts: [
    { id: "mhp-c1", company: "SYN.MHP", thesisId: "thesis-mhp", name: "Three new facility openings in H2 2026", type: "facility_opening", expectedStart: "2026-07-01", expectedEnd: "2026-12-31", status: "in_progress", requiredEvidence: "Opening announcements and facility count in Q3/Q4 results", linkedMetrics: ["facilities"], expectedImpact: "~$110mm FY2027E revenue" },
    { id: "mhp-c2", company: "SYN.MHP", thesisId: "thesis-mhp", name: "Commercial payer contract renewal", type: "contract", expectedStart: "2026-06-01", expectedEnd: "2026-09-30", status: "delayed", requiredEvidence: "Management confirmation of renewed rates", linkedMetrics: ["ebitda_margin"], expectedImpact: "+50 bps reimbursement rate change" },
    { id: "mhp-c3", company: "SYN.MHP", thesisId: "thesis-mhp", name: "FY2026 results and FY2027 guidance", type: "earnings", expectedStart: "2027-02-15", expectedEnd: "2027-02-28", status: "pending", requiredEvidence: "FY2026 annual results", linkedMetrics: ["revenue_growth_yoy"] },
  ],
});
// ---------- synthetic statements in the same compact format as the SEC snapshots ----------
type C = { m: string; u: string; s?: string; e: string; p: string; fy: number; fp: string; v: number; f: string; d: string; a: string; c: string };
const stmt: Record<string, C[]> = {};
const peerFin: Record<string, { rev: number; ebitda: number; nd: number; sh: number }> = {
  "SYN.CRS": { rev: 9850, ebitda: 1610, nd: 3950, sh: 142 },
  "SYN.BAY": { rev: 4120, ebitda: 590, nd: 1480, sh: 96.5 },
  "SYN.SUM": { rev: 3870, ebitda: 655, nd: 1210, sh: 58.3 },
  "SYN.LAK": { rev: 6230, ebitda: 840, nd: 2890, sh: 210 },
  "SYN.PIN": { rev: 3340, ebitda: 612, nd: 980, sh: 41.2 },
};
const emit = (t: string, arr: C[], m: string, unit: string, start: string | undefined, end: string, p: string, fy: number, fp: string, v: number, filed: string) =>
  arr.push({ m, u: unit, s: start, e: end, p, fy, fp, v, f: "SYNTHETIC", d: filed, a: `SYN-${t}-${end}`, c: "synthetic" });
// Meridian: FY2023–FY2025 from the model's historical columns (×1e6 to USD)
{
  const arr: C[] = [];
  hist.forEach((h, i) => {
    const y = 2023 + i;
    const s = `${y}-01-01`;
    const e = `${y}-12-31`;
    const filed = `${y + 1}-02-${String(20 + i).padStart(2, "0")}`;
    const D = (m: string, v: number, unit = "USD") => emit("SYN.MHP", arr, m, unit, s, e, "FY", y, "FY", v, filed);
    const I = (m: string, v: number) => emit("SYN.MHP", arr, m, "USD", undefined, e, "I", y, "FY", v * 1e6, filed);
    D("revenue", h.rev * 1e6);
    D("labor_expense", h.salaries * 1e6);
    D("supplies_expense", h.supplies * 1e6);
    D("operating_expenses", (h.salaries + h.supplies + h.other + h.corp + h.da) * 1e6);
    D("operating_income", (h.rev - h.salaries - h.supplies - h.other - h.corp - h.da) * 1e6);
    D("d_and_a", h.da * 1e6);
    D("interest_expense", h.intExp * 1e6);
    D("pretax_income", (h.ni + h.taxes) * 1e6);
    D("income_tax", h.taxes * 1e6);
    D("net_income", h.ni * 1e6);
    D("eps_diluted", h.ni / h.shares, "USD/shares");
    D("diluted_shares", h.shares * 1e6, "shares");
    D("cfo", h.cfo * 1e6);
    D("capex", h.capex * 1e6);
    D("buybacks", h.buyback * 1e6);
    D("dividends", h.dividends * 1e6);
    D("debt_repaid", h.repay * 1e6);
    I("cash", h.cash);
    I("receivables", h.ar);
    I("inventory", h.inv);
    I("current_assets", h.cash + h.ar + h.inv + h.otherCA);
    I("ppe", h.ppe);
    I("total_assets", h.cash + h.ar + h.inv + h.otherCA + h.ppe + h.goodwill);
    I("accounts_payable", h.ap);
    I("current_liabilities", h.ap + h.accruedLiab + h.otherCL);
    I("long_term_debt", h.debt);
    I("total_liabilities", h.ap + h.accruedLiab + h.otherCL + h.debt + h.otherLTL);
    I("equity", h.equity);
  });
  stmt["SYN.MHP"] = arr;
}
for (const [t, p] of Object.entries(peerFin)) {
  const arr: C[] = [];
  const rnd = mulberry32(t.length * 97 + p.rev);
  [2023, 2024, 2025].forEach((y, i) => {
    const g = Math.pow(1.06 + (rnd() - 0.5) * 0.02, 2 - i);
    const rev = (p.rev / g) * 1e6;
    const m = p.ebitda / p.rev + (rnd() - 0.5) * 0.01;
    const ebitda = rev * m;
    const da = rev * 0.045;
    const intExp = (p.nd + 400) * 0.065 * 1e6;
    const pretax = ebitda - da - intExp;
    const tax = Math.max(0, pretax) * 0.24;
    const s = `${y}-01-01`;
    const e = `${y}-12-31`;
    const filed = `${y + 1}-02-25`;
    const D = (mm: string, v: number, unit = "USD") => emit(t, arr, mm, unit, s, e, "FY", y, "FY", v, filed);
    const I = (mm: string, v: number) => emit(t, arr, mm, "USD", undefined, e, "I", y, "FY", v, filed);
    D("revenue", rev);
    D("labor_expense", rev * (0.46 + (rnd() - 0.5) * 0.02));
    D("d_and_a", da);
    D("interest_expense", intExp);
    D("operating_income", ebitda - da);
    D("pretax_income", pretax);
    D("income_tax", tax);
    D("net_income", pretax - tax);
    D("eps_diluted", (pretax - tax) / (p.sh * 1e6), "USD/shares");
    D("diluted_shares", p.sh * 1e6, "shares");
    D("cfo", (ebitda - intExp - tax) * 0.92);
    D("capex", rev * 0.05);
    I("cash", 400e6);
    I("long_term_debt", (p.nd + 400) * 1e6);
    I("total_assets", rev * 0.95);
    I("equity", rev * 0.12);
  });
  stmt[t] = arr;
}
write("synthetic_statements.json", { _notice: NOTICE, statements: stmt });

console.log(`synthetic fixtures written (${rows.length - 1} price rows; MHP entry ${entryDate} @ ${entryPrice}; last ${lastByTicker["SYN.MHP"]})`);
