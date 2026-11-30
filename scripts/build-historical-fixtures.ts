/**
 * Builds the verified historical replay dataset and SEC statement snapshots from official SEC EDGAR data.
 *   SEC_USER_AGENT="Your Name your@email" npm run fetch:historical
 * Reported values are taken verbatim from XBRL company facts; derived values record their formula.
 * Analyst forecasts, thesis text, rules and catalysts in replay_manifest.json are ILLUSTRATIVE.
 */
import fs from "node:fs";
import path from "node:path";
import {
  buildStatement,
  companyFactsUrl,
  normalizeCompanyFacts,
  recentFilings,
  secFetchJson,
  submissionsUrl,
  type CompanyFacts,
  type FinancialObservation,
  type Submissions,
} from "../lib/data-providers/sec";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "fixtures/historical");
const CACHE = path.join(ROOT, ".data/sec");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(CACHE, { recursive: true });

const COMPANIES = [
  { ticker: "HCA", cik: 860730 },
  { ticker: "UHS", cik: 352915 },
  { ticker: "THC", cik: 70318 },
  { ticker: "CYH", cik: 1108109 },
];

async function cached<T>(name: string, url: string): Promise<T> {
  const p = path.join(CACHE, name);
  if (fs.existsSync(p) && Date.now() - fs.statSync(p).mtimeMs < 7 * 86400000) return JSON.parse(fs.readFileSync(p, "utf8"));
  const data = await secFetchJson<T>(url);
  fs.writeFileSync(p, JSON.stringify(data));
  return data;
}

function compact(o: FinancialObservation) {
  return { m: o.metric, c: o.concept, u: o.unit, s: o.start, e: o.end, p: o.periodType, fy: o.fy, fp: o.fp, v: o.value, f: o.form, d: o.filed, a: o.accn };
}

async function main() {
  const retrievedAt = new Date().toISOString().slice(0, 10);
  // ---------- statement snapshots for the research terminal ----------
  const snapshots: Record<string, unknown> = {};
  let hcaObs: FinancialObservation[] = [];
  let hcaSub: Submissions | null = null;
  for (const c of COMPANIES) {
    const facts = await cached<CompanyFacts>(`${c.ticker}_facts.json`, companyFactsUrl(c.cik));
    const sub = await cached<Submissions>(`${c.ticker}_sub.json`, submissionsUrl(c.cik));
    const obs = normalizeCompanyFacts(facts).filter((o) => o.end >= "2019-01-01");
    if (c.ticker === "HCA") {
      hcaObs = obs;
      hcaSub = sub;
    }
    const filings = recentFilings(sub, ["10-K", "10-Q"]).filter((f) => f.filed >= "2020-01-01");
    snapshots[c.ticker] = {
      ticker: c.ticker,
      cik: c.cik,
      name: sub.name,
      sic: sub.sicDescription,
      fiscalYearEnd: sub.fiscalYearEnd,
      retrievedAt,
      source: companyFactsUrl(c.cik),
      filings: filings.map((f) => ({ accn: f.accn, form: f.form, filed: f.filed, reportDate: f.reportDate, url: f.url, doc: f.primaryDocUrl })),
      observations: obs.map(compact),
    };
    fs.writeFileSync(path.join(OUT, `sec_snapshot_${c.ticker}.json`), JSON.stringify(snapshots[c.ticker]));
    console.log(`${c.ticker}: ${obs.length} observations, ${filings.length} filings`);
  }

  // ---------- HCA replay ----------
  const sub = hcaSub!;
  const filings = recentFilings(sub, ["10-K", "10-Q"]);
  const pickFiling = (reportDate: string, form: string) => filings.find((f) => f.reportDate === reportDate && f.form === form)!;
  const replayFilings = [
    { id: "fy2023-10k", ...pickFiling("2023-12-31", "10-K"), period: "FY2023" },
    { id: "q1-2024-10q", ...pickFiling("2024-03-31", "10-Q"), period: "Q1 2024" },
    { id: "q2-2024-10q", ...pickFiling("2024-06-30", "10-Q"), period: "Q2 2024" },
    { id: "q3-2024-10q", ...pickFiling("2024-09-30", "10-Q"), period: "Q3 2024" },
    { id: "fy2024-10k", ...pickFiling("2024-12-31", "10-K"), period: "FY2024" },
  ];
  for (const f of replayFilings) if (!f.accn) throw new Error(`Missing filing for ${f.period}`);

  // As-originally-reported value: earliest filing that reported the period
  const firstReported = (metric: string, start: string | undefined, end: string) =>
    hcaObs
      .filter((o) => o.metric === metric && o.end === end && (start === undefined || o.start === start))
      .sort((a, b) => a.filed.localeCompare(b.filed))[0];

  const quarters = [
    { label: "Q1 2023", start: "2023-01-01", end: "2023-03-31", prior: null },
    { label: "Q2 2023", start: "2023-04-01", end: "2023-06-30", prior: null },
    { label: "Q3 2023", start: "2023-07-01", end: "2023-09-30", prior: null },
    { label: "Q4 2023", start: "2023-10-01", end: "2023-12-31", prior: null },
    { label: "Q1 2024", start: "2024-01-01", end: "2024-03-31", prior: "Q1 2023" },
    { label: "Q2 2024", start: "2024-04-01", end: "2024-06-30", prior: "Q2 2023" },
    { label: "Q3 2024", start: "2024-07-01", end: "2024-09-30", prior: "Q3 2023" },
    { label: "Q4 2024", start: "2024-10-01", end: "2024-12-31", prior: "Q4 2023" },
  ];
  const fyPeriods = [
    { label: "FY2021", start: "2021-01-01", end: "2021-12-31" },
    { label: "FY2022", start: "2022-01-01", end: "2022-12-31" },
    { label: "FY2023", start: "2023-01-01", end: "2023-12-31" },
    { label: "FY2024", start: "2024-01-01", end: "2024-12-31" },
  ];

  type Obs = {
    metric: string;
    period: string;
    periodEnd: string;
    value: number;
    unit: string;
    source: string;
    sourceLabel: string;
    filed: string;
    basis: "reported" | "derived";
    concept?: string;
    accn?: string;
    derivation?: string;
    verification: "verified";
  };
  const observations: Obs[] = [];
  const label = (o: FinancialObservation) => `HCA ${o.form} filed ${o.filed} (accession ${o.accn}), XBRL ${o.concept}`;
  const push = (metric: string, period: string, o: FinancialObservation, unit = "USD") =>
    observations.push({ metric, period, periodEnd: o.end, value: o.value, unit, source: o.sourceUrl, sourceLabel: label(o), filed: o.filed, basis: "reported", concept: o.concept, accn: o.accn, verification: "verified" });

  // Discrete quarter values: use the reported 3-month fact; for Q4 derive FY − 9M YTD from the 10-K + Q3 10-Q
  const qValue = (metric: string, q: (typeof quarters)[number]) => {
    const direct = firstReported(metric, q.start, q.end);
    if (direct) return { value: direct.value, o: direct, derivation: undefined as string | undefined, filed: direct.filed };
    const fyStart = q.start.slice(0, 4) + "-01-01";
    const fy = firstReported(metric, fyStart, q.end);
    const nine = firstReported(metric, fyStart, q.start.slice(0, 4) + "-09-30");
    const six = firstReported(metric, fyStart, q.start.slice(0, 4) + "-06-30");
    const three = firstReported(metric, fyStart, q.start.slice(0, 4) + "-03-31");
    const priorYtd = q.end.endsWith("12-31") ? nine : q.end.endsWith("09-30") ? six : q.end.endsWith("06-30") ? three : undefined;
    if (!fy || !priorYtd) return null;
    return {
      value: fy.value - priorYtd.value,
      o: fy,
      derivation: `${fy.periodType === "FY" ? "Fiscal year" : "YTD"} ${fy.concept} ${fy.value} (${fy.form} ${fy.filed}) − YTD through ${priorYtd.end} ${priorYtd.value} (${priorYtd.form} ${priorYtd.filed})`,
      filed: fy.filed > priorYtd.filed ? fy.filed : priorYtd.filed,
    };
  };

  const qMetrics = ["revenue", "labor_expense", "supplies_expense", "pretax_income", "interest_expense", "d_and_a", "net_income", "cfo", "capex", "buybacks"];
  const qVals: Record<string, Record<string, { value: number; filed: string; source: string }>> = {};
  for (const q of quarters) {
    for (const m of qMetrics) {
      const r = qValue(m, q);
      if (!r) continue;
      qVals[m] ??= {};
      qVals[m][q.label] = { value: r.value, filed: r.filed, source: r.o.sourceUrl };
      if (r.derivation)
        observations.push({ metric: m, period: q.label, periodEnd: q.end, value: r.value, unit: "USD", source: r.o.sourceUrl, sourceLabel: label(r.o), filed: r.filed, basis: "derived", derivation: r.derivation, verification: "verified" });
      else push(m, q.label, r.o);
    }
    const eps = firstReported("eps_diluted", q.start, q.end);
    if (eps) push("eps_diluted", q.label, eps, "USD/share");
  }
  for (const p of fyPeriods) {
    for (const m of ["revenue", "labor_expense", "net_income", "pretax_income", "interest_expense", "d_and_a", "cfo", "capex", "buybacks", "eps_diluted", "diluted_shares"]) {
      const o = firstReported(m, p.start, p.end);
      if (o) push(m, p.label, o, m === "eps_diluted" ? "USD/share" : m === "diluted_shares" ? "shares" : "USD");
    }
    for (const m of ["cash", "long_term_debt", "equity", "receivables"]) {
      const o = firstReported(m, undefined, p.end);
      if (o) push(m, p.label, o);
    }
  }
  // Derived ratios (quarterly + annual)
  const derive = (metric: string, period: string, end: string, value: number, unit: string, derivation: string, filed: string, source: string) =>
    observations.push({ metric, period, periodEnd: end, value, unit, source, sourceLabel: "Application-derived from SEC XBRL values", filed, basis: "derived", derivation, verification: "verified" });
  const find = (metric: string, period: string) => observations.find((o) => o.metric === metric && o.period === period);
  const allPeriods = [...quarters.map((q) => ({ label: q.label, end: q.end, prior: q.prior })), ...fyPeriods.map((p, i) => ({ label: p.label, end: p.end, prior: i > 0 ? fyPeriods[i - 1].label : null }))];
  for (const p of allPeriods) {
    const rev = find("revenue", p.label);
    const lab = find("labor_expense", p.label);
    const pt = find("pretax_income", p.label);
    const ie = find("interest_expense", p.label);
    const da = find("d_and_a", p.label);
    if (rev && lab) derive("labor_pct_revenue", p.label, p.end, lab.value / rev.value, "%", `Salaries & benefits ${lab.value} / revenue ${rev.value}`, [rev.filed, lab.filed].sort().pop()!, rev.source);
    if (rev && pt && ie && da) {
      const e = pt.value + ie.value + da.value;
      derive("ebitda_derived", p.label, p.end, e, "USD", `Pretax income ${pt.value} + interest expense ${ie.value} + D&A ${da.value} (not company-adjusted EBITDA)`, [pt.filed, ie.filed, da.filed].sort().pop()!, pt.source);
      derive("ebitda_margin_derived", p.label, p.end, e / rev.value, "%", `Derived EBITDA ${e} / revenue ${rev.value}`, [pt.filed, rev.filed].sort().pop()!, pt.source);
    }
    if (p.prior && rev) {
      const prior = find("revenue", p.prior);
      if (prior) derive("revenue_growth_yoy", p.label, p.end, rev.value / prior.value - 1, "%", `Revenue ${rev.value} / ${p.prior} revenue ${prior.value} − 1`, [rev.filed, prior.filed].sort().pop()!, rev.source);
      const eps = find("eps_diluted", p.label);
      const epsPrior = find("eps_diluted", p.prior);
      if (eps && epsPrior) derive("eps_growth_yoy", p.label, p.end, eps.value / epsPrior.value - 1, "%", `Diluted EPS ${eps.value} / ${p.prior} ${epsPrior.value} − 1`, [eps.filed, epsPrior.filed].sort().pop()!, eps.source);
    }
  }
  // Operating KPI not in XBRL: explicitly unavailable
  const unavailable = [
    { metric: "equivalent_admissions_growth", label: "Same-facility equivalent admissions growth", reason: "Disclosed in MD&A / earnings releases as text, not as an XBRL fact. Not extracted or verified in this dataset.", diligence: "Extract same-facility equivalent admissions growth from each 10-Q MD&A and verify against the earnings release before using it in a monitoring rule." },
  ];

  const sources = {
    _notice: "Primary-source references for the HCA Healthcare historical replay. Values were retrieved from SEC EDGAR XBRL company facts.",
    company: { name: sub.name, ticker: "HCA", cik: 860730, sic: sub.sicDescription, fiscalYearEnd: sub.fiscalYearEnd },
    retrievedAt,
    datasets: [
      { title: "SEC XBRL company facts — HCA Healthcare", url: companyFactsUrl(860730), publisher: "U.S. Securities and Exchange Commission" },
      { title: "SEC submissions — HCA Healthcare", url: submissionsUrl(860730), publisher: "U.S. Securities and Exchange Commission" },
    ],
    filings: replayFilings.map((f) => ({ id: f.id, title: `HCA Healthcare ${f.form} for period ended ${f.reportDate}`, form: f.form, period: f.period, reportDate: f.reportDate, filed: f.filed, accessionNumber: f.accn, indexUrl: f.url, documentUrl: f.primaryDocUrl, publisher: "HCA Healthcare, Inc. via SEC EDGAR", documentType: f.form === "10-K" ? "annual_report" : "quarterly_report" })),
  };
  fs.writeFileSync(path.join(OUT, "sources.json"), JSON.stringify(sources, null, 2));
  fs.writeFileSync(path.join(OUT, "financial_observations.json"), JSON.stringify({ _notice: "Reported values are verbatim SEC XBRL facts as originally reported. 'derived' rows are application calculations with their formula recorded.", company: "HCA", unavailable, observations }, null, 2));

  const events = replayFilings.slice(1).map((f) => ({
    id: f.id,
    company: "HCA",
    type: f.form === "10-K" ? "annual_report" : "quarterly_report",
    period: f.period,
    reportDate: f.reportDate,
    filed: f.filed,
    title: `${f.period} results (${f.form})`,
    sourceUrl: f.url,
    accessionNumber: f.accn,
  }));
  fs.writeFileSync(path.join(OUT, "earnings_events.json"), JSON.stringify({ _notice: "Event dates are SEC filing dates of the periodic reports (the earnings press release may precede them).", events }, null, 2));

  // Quick console summary for verification
  const statement = buildStatement(hcaObs, "income", "annual", { maxPeriods: 4 });
  console.log("HCA annual revenue:", statement.periods.map((p, i) => `${p.label}=${statement.rows.find((r) => r.metric.id === "revenue")!.cells[i].value}`).join(" "));
  for (const m of ["revenue_growth_yoy", "labor_pct_revenue", "ebitda_margin_derived", "eps_diluted"])
    console.log(m, observations.filter((o) => o.metric === m).map((o) => `${o.period}:${o.unit === "%" ? (o.value * 100).toFixed(2) + "%" : o.value}@${o.filed}`).join(" "));
  console.log(`wrote ${observations.length} observations`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
