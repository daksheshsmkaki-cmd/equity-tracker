/**
 * SEC EDGAR adapter (server-side only). Uses the public endpoints documented at
 * https://www.sec.gov/search-filings/edgar-application-programming-interfaces
 *   - https://www.sec.gov/files/company_tickers.json
 *   - https://data.sec.gov/submissions/CIK##########.json
 *   - https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json
 * SEC fair-access policy: declare a User-Agent and stay well below 10 requests/second.
 */

export interface SecFact {
  start?: string;
  end: string;
  val: number;
  accn: string;
  fy: number;
  fp: string;
  form: string;
  filed: string;
  frame?: string;
}

export interface CompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { label: string; description?: string; units: Record<string, SecFact[]> }>>;
}

export type StatementKind = "income" | "balance" | "cashflow";

export interface MetricDef {
  id: string;
  label: string;
  statement: StatementKind;
  concepts: string[];
  unit: "USD" | "USD/shares" | "shares";
  /** "duration" facts cover a period, "instant" facts a point in time */
  kind: "duration" | "instant";
  /** cash flow facts in 10-Qs are cumulative year-to-date */
  ytd?: boolean;
  sign?: 1 | -1;
}

/** Normalised metric catalogue. Concepts are tried in order; the first one with data is used per period. */
export const METRICS: MetricDef[] = [
  { id: "revenue", label: "Revenue", statement: "income", concepts: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax"], unit: "USD", kind: "duration" },
  { id: "cost_of_revenue", label: "Cost of revenue", statement: "income", concepts: ["CostOfRevenue", "CostOfGoodsAndServicesSold"], unit: "USD", kind: "duration" },
  { id: "gross_profit", label: "Gross profit", statement: "income", concepts: ["GrossProfit"], unit: "USD", kind: "duration" },
  { id: "labor_expense", label: "Salaries & benefits", statement: "income", concepts: ["LaborAndRelatedExpense", "SalariesWagesAndOfficersCompensation", "SalariesAndWages"], unit: "USD", kind: "duration" },
  { id: "supplies_expense", label: "Supplies", statement: "income", concepts: ["SuppliesExpense"], unit: "USD", kind: "duration" },
  { id: "operating_expenses", label: "Total costs & expenses", statement: "income", concepts: ["CostsAndExpenses", "OperatingExpenses"], unit: "USD", kind: "duration" },
  { id: "operating_income", label: "Operating income", statement: "income", concepts: ["OperatingIncomeLoss"], unit: "USD", kind: "duration" },
  { id: "d_and_a", label: "Depreciation & amortization", statement: "income", concepts: ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet"], unit: "USD", kind: "duration" },
  { id: "interest_expense", label: "Interest expense", statement: "income", concepts: ["InterestExpense", "InterestExpenseNonoperating", "InterestExpenseDebt"], unit: "USD", kind: "duration" },
  { id: "pretax_income", label: "Pretax income", statement: "income", concepts: ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"], unit: "USD", kind: "duration" },
  { id: "income_tax", label: "Income taxes", statement: "income", concepts: ["IncomeTaxExpenseBenefit"], unit: "USD", kind: "duration" },
  { id: "net_income", label: "Net income (attributable)", statement: "income", concepts: ["NetIncomeLoss"], unit: "USD", kind: "duration" },
  { id: "eps_diluted", label: "Diluted EPS", statement: "income", concepts: ["EarningsPerShareDiluted"], unit: "USD/shares", kind: "duration" },
  { id: "diluted_shares", label: "Diluted weighted-average shares", statement: "income", concepts: ["WeightedAverageNumberOfDilutedSharesOutstanding"], unit: "shares", kind: "duration" },
  { id: "cash", label: "Cash & equivalents", statement: "balance", concepts: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"], unit: "USD", kind: "instant" },
  { id: "receivables", label: "Accounts receivable", statement: "balance", concepts: ["AccountsReceivableNetCurrent"], unit: "USD", kind: "instant" },
  { id: "inventory", label: "Inventories", statement: "balance", concepts: ["InventoryNet"], unit: "USD", kind: "instant" },
  { id: "current_assets", label: "Total current assets", statement: "balance", concepts: ["AssetsCurrent"], unit: "USD", kind: "instant" },
  { id: "ppe", label: "PP&E, net", statement: "balance", concepts: ["PropertyPlantAndEquipmentNet"], unit: "USD", kind: "instant" },
  { id: "total_assets", label: "Total assets", statement: "balance", concepts: ["Assets"], unit: "USD", kind: "instant" },
  { id: "accounts_payable", label: "Accounts payable", statement: "balance", concepts: ["AccountsPayableCurrent"], unit: "USD", kind: "instant" },
  { id: "current_liabilities", label: "Total current liabilities", statement: "balance", concepts: ["LiabilitiesCurrent"], unit: "USD", kind: "instant" },
  { id: "short_term_debt", label: "Current portion of debt", statement: "balance", concepts: ["LongTermDebtCurrent", "DebtCurrent", "ShortTermBorrowings"], unit: "USD", kind: "instant" },
  { id: "long_term_debt", label: "Long-term debt (incl. current)", statement: "balance", concepts: ["LongTermDebt", "LongTermDebtNoncurrent"], unit: "USD", kind: "instant" },
  { id: "total_liabilities", label: "Total liabilities", statement: "balance", concepts: ["Liabilities"], unit: "USD", kind: "instant" },
  { id: "equity", label: "Shareholders' equity", statement: "balance", concepts: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"], unit: "USD", kind: "instant" },
  { id: "cfo", label: "Cash flow from operations", statement: "cashflow", concepts: ["NetCashProvidedByUsedInOperatingActivities"], unit: "USD", kind: "duration", ytd: true },
  { id: "capex", label: "Capital expenditures", statement: "cashflow", concepts: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"], unit: "USD", kind: "duration", ytd: true },
  { id: "cfi", label: "Cash flow from investing", statement: "cashflow", concepts: ["NetCashProvidedByUsedInInvestingActivities"], unit: "USD", kind: "duration", ytd: true },
  { id: "cff", label: "Cash flow from financing", statement: "cashflow", concepts: ["NetCashProvidedByUsedInFinancingActivities"], unit: "USD", kind: "duration", ytd: true },
  { id: "debt_issued", label: "Debt issuance", statement: "cashflow", concepts: ["ProceedsFromIssuanceOfLongTermDebt", "ProceedsFromIssuanceOfDebt"], unit: "USD", kind: "duration", ytd: true },
  { id: "debt_repaid", label: "Debt repayment", statement: "cashflow", concepts: ["RepaymentsOfLongTermDebt", "RepaymentsOfDebt"], unit: "USD", kind: "duration", ytd: true },
  { id: "buybacks", label: "Share repurchases", statement: "cashflow", concepts: ["PaymentsForRepurchaseOfCommonStock"], unit: "USD", kind: "duration", ytd: true },
  { id: "dividends", label: "Dividends paid", statement: "cashflow", concepts: ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"], unit: "USD", kind: "duration", ytd: true },
];

export const metricById = (id: string) => METRICS.find((m) => m.id === id);

export type Basis = "reported" | "derived" | "company_adjusted" | "manual" | "synthetic";

export interface FinancialObservation {
  companyCik: number;
  metric: string;
  concept: string;
  unit: string;
  start?: string;
  end: string;
  /** "FY" | "Q1".."Q4" — fiscal period of the value itself (not of the filing) */
  periodType: "FY" | "Q" | "YTD" | "I";
  fy: number;
  fp: string;
  value: number;
  form: string;
  filed: string;
  accn: string;
  sourceUrl: string;
  basis: Basis;
  derivation?: string;
}

const pad = (cik: number | string) => String(cik).replace(/\D/g, "").padStart(10, "0");

export const filingIndexUrl = (cik: number, accn: string) =>
  `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accn.replace(/-/g, "")}/${accn}-index.htm`;

// ---------------- HTTP client with conservative rate limiting, retries and caching ----------------
const MIN_INTERVAL_MS = 250; // ≤ 4 requests/second
let lastRequest = 0;
const memoryCache = new Map<string, { at: number; data: unknown }>();
const ALLOWED_HOSTS = new Set(["www.sec.gov", "data.sec.gov"]);

export function secUserAgent(): string {
  return process.env.SEC_USER_AGENT?.trim() || "EquityTracker/0.1 (open-source research tool; set SEC_USER_AGENT)";
}

export async function secFetchJson<T>(url: string, opts: { ttlMs?: number; fetchImpl?: typeof fetch } = {}): Promise<T> {
  const u = new URL(url);
  if (u.protocol !== "https:" || !ALLOWED_HOSTS.has(u.hostname)) throw new Error("Blocked non-SEC URL"); // SSRF guard
  const ttl = opts.ttlMs ?? 6 * 3600 * 1000;
  const hit = memoryCache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.data as T;
  const f = opts.fetchImpl ?? fetch;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = Math.max(0, lastRequest + MIN_INTERVAL_MS - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastRequest = Date.now();
    try {
      const res = await f(url, { headers: { "User-Agent": secUserAgent(), Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`SEC responded ${res.status}`);
      if (res.status === 404) throw Object.assign(new Error("Not found at SEC"), { status: 404 });
      if (!res.ok) throw new Error(`SEC responded ${res.status}`);
      const data = (await res.json()) as T;
      memoryCache.set(url, { at: Date.now(), data });
      return data;
    } catch (e: any) {
      lastErr = e;
      if (e?.status === 404) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("SEC request failed");
}

export interface TickerEntry {
  cik: number;
  ticker: string;
  title: string;
}

export async function loadTickers(fetchImpl?: typeof fetch): Promise<TickerEntry[]> {
  const raw = await secFetchJson<Record<string, { cik_str: number; ticker: string; title: string }>>("https://www.sec.gov/files/company_tickers.json", {
    ttlMs: 24 * 3600 * 1000,
    fetchImpl,
  });
  return Object.values(raw).map((r) => ({ cik: r.cik_str, ticker: r.ticker.toUpperCase(), title: r.title }));
}

export async function tickerToCik(ticker: string, fetchImpl?: typeof fetch): Promise<TickerEntry | null> {
  const t = ticker.trim().toUpperCase();
  return (await loadTickers(fetchImpl)).find((x) => x.ticker === t) ?? null;
}

export const companyFactsUrl = (cik: number | string) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${pad(cik)}.json`;
export const submissionsUrl = (cik: number | string) => `https://data.sec.gov/submissions/CIK${pad(cik)}.json`;

export interface Submissions {
  cik: string;
  name: string;
  tickers: string[];
  sicDescription?: string;
  fiscalYearEnd?: string;
  filings: { recent: { accessionNumber: string[]; filingDate: string[]; reportDate: string[]; form: string[]; primaryDocument: string[] } };
}

export interface FilingRef {
  accn: string;
  form: string;
  filed: string;
  reportDate: string;
  url: string;
  primaryDocUrl: string;
}

export function recentFilings(sub: Submissions, forms = ["10-K", "10-Q", "8-K"]): FilingRef[] {
  const r = sub.filings.recent;
  const cik = Number(sub.cik);
  const out: FilingRef[] = [];
  for (let i = 0; i < r.form.length; i++) {
    if (!forms.includes(r.form[i])) continue;
    out.push({
      accn: r.accessionNumber[i],
      form: r.form[i],
      filed: r.filingDate[i],
      reportDate: r.reportDate[i],
      url: filingIndexUrl(cik, r.accessionNumber[i]),
      primaryDocUrl: `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, "")}/${r.primaryDocument[i]}`,
    });
  }
  return out;
}

// ---------------- XBRL normalisation ----------------
const months = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 86400000 / 30.44);

/**
 * Normalise company facts into observations. Every (metric, period, filing) combination is kept so that
 * as-of queries can reconstruct what was known on a given date (restatements appear as later filings).
 * Duplicate facts within the same filing are removed. Values are never defaulted to zero.
 */
export function normalizeCompanyFacts(cf: CompanyFacts, metrics: MetricDef[] = METRICS): FinancialObservation[] {
  const out: FinancialObservation[] = [];
  const gaap = cf.facts["us-gaap"] ?? {};
  for (const m of metrics) {
    const coveredByEarlierConcept = new Set<string>();
    for (const concept of m.concepts) {
      const c = gaap[concept];
      const facts = c?.units?.[m.unit];
      if (!facts) continue;
      const dedupe = new Set<string>();
      const coveredHere = new Set<string>();
      for (const f of facts) {
        if (!/^10-[KQ]/.test(f.form)) continue;
        let periodType: FinancialObservation["periodType"];
        if (m.kind === "instant") periodType = "I";
        else {
          if (!f.start) continue;
          const mo = months(f.start, f.end);
          if (mo >= 11 && mo <= 13) periodType = "FY";
          else if (mo >= 2 && mo <= 4) periodType = "Q";
          else periodType = "YTD";
        }
        const periodKey = `${f.start ?? ""}|${f.end}`;
        // a lower-priority concept only fills periods the preferred concept does not cover
        if (coveredByEarlierConcept.has(periodKey)) continue;
        const key = `${periodKey}|${f.accn}`;
        if (dedupe.has(key)) continue; // duplicate fact within the same filing
        dedupe.add(key);
        coveredHere.add(periodKey);
        out.push({
          companyCik: cf.cik,
          metric: m.id,
          concept,
          unit: m.unit,
          start: f.start,
          end: f.end,
          periodType,
          fy: f.fy,
          fp: f.fp,
          value: f.val * (m.sign ?? 1),
          form: f.form,
          filed: f.filed,
          accn: f.accn,
          sourceUrl: filingIndexUrl(cf.cik, f.accn),
          basis: "reported",
        });
      }
      for (const k of coveredHere) coveredByEarlierConcept.add(k);
    }
  }
  return out;
}

/** The observation known as of a date for a given period: latest filing on or before asOf. */
export function asOf(obs: FinancialObservation[], date?: string): FinancialObservation[] {
  const best = new Map<string, FinancialObservation>();
  for (const o of obs) {
    if (date && o.filed > date) continue;
    const k = `${o.metric}|${o.start ?? ""}|${o.end}`;
    const prev = best.get(k);
    if (!prev || o.filed > prev.filed) best.set(k, o);
  }
  return [...best.values()];
}

export interface PeriodColumn {
  key: string; // e.g. FY2023, Q1 2024, LTM Sep-2024
  label: string;
  start?: string;
  end: string;
  type: "FY" | "Q" | "LTM";
}

export interface StatementCell {
  value: number | null;
  obs?: FinancialObservation;
  derived?: string;
}

export interface StatementTable {
  periods: PeriodColumn[];
  rows: { metric: MetricDef; cells: StatementCell[] }[];
}

const fyLabel = (end: string, fyeMonth: number) => {
  const d = new Date(end + "T00:00:00Z");
  const y = d.getUTCFullYear() + (d.getUTCMonth() + 1 > fyeMonth ? 1 : 0);
  return y;
};

/**
 * Build an annual, quarterly or LTM statement view. Quarterly flow values come from discrete-quarter facts
 * when reported, otherwise from YTD differences (Q2 = 6M − 3M, Q4 = FY − 9M), and are marked as derived.
 */
export function buildStatement(
  obs: FinancialObservation[],
  statement: StatementKind,
  freq: "annual" | "quarterly" | "ltm",
  opts: { asOfDate?: string; fiscalYearEndMonth?: number; maxPeriods?: number } = {},
): StatementTable {
  const fye = opts.fiscalYearEndMonth ?? 12;
  const known = asOf(obs, opts.asOfDate);
  const metrics = METRICS.filter((m) => m.statement === statement);
  const byMetric = new Map<string, FinancialObservation[]>();
  for (const o of known) {
    if (!byMetric.has(o.metric)) byMetric.set(o.metric, []);
    byMetric.get(o.metric)!.push(o);
  }
  // Determine period columns from revenue (or any metric) coverage
  const anchorObs = known.filter((o) => (statement === "balance" ? o.periodType === "I" : o.periodType === "FY" || o.periodType === "Q" || o.periodType === "YTD"));
  const endDates = new Set<string>();
  for (const o of anchorObs) {
    if (freq === "annual" && (o.periodType === "FY" || (statement === "balance" && new Date(o.end).getUTCMonth() + 1 === fye))) endDates.add(o.end);
    if (freq !== "annual") endDates.add(o.end);
  }
  const ends = [...endDates].sort();
  const max = opts.maxPeriods ?? (freq === "annual" ? 5 : 8);
  const chosen = ends.slice(-max);
  const periods: PeriodColumn[] = chosen.map((end) => {
    if (freq === "annual") return { key: `FY${fyLabel(end, fye)}`, label: `FY${fyLabel(end, fye)}`, end, type: "FY" as const };
    if (freq === "ltm") return { key: `LTM ${end}`, label: `LTM ${end.slice(0, 7)}`, end, type: "LTM" as const };
    const d = new Date(end + "T00:00:00Z");
    const fy = fyLabel(end, fye);
    const monthsInto = ((d.getUTCMonth() + 1 - fye + 12 - 1) % 12) + 1;
    return { key: `Q${Math.ceil(monthsInto / 3)} FY${fy}`, label: `Q${Math.ceil(monthsInto / 3)} ${fy}`, end, type: "Q" as const };
  });

  const quarterValue = (m: MetricDef, end: string): StatementCell => {
    const list = byMetric.get(m.id) ?? [];
    const q = list.find((o) => o.end === end && o.periodType === "Q");
    if (q) return { value: q.value, obs: q };
    // derive from YTD / FY minus prior YTD
    const cum = list.filter((o) => o.end === end && (o.periodType === "YTD" || o.periodType === "FY")).sort((a, b) => (a.start! < b.start! ? -1 : 1))[0];
    if (!cum || !cum.start) return { value: null };
    const span = months(cum.start, end);
    if (span <= 4) return { value: cum.value, obs: cum };
    const prior = list.find((o) => o.start === cum.start && o.end !== end && months(cum.start!, o.end) === span - 3);
    if (!prior) return { value: null };
    return { value: cum.value - prior.value, obs: cum, derived: `${cum.periodType === "FY" ? "FY" : `${span}M YTD`} (${cum.value}) − ${span - 3}M YTD (${prior.value})` };
  };

  const rows = metrics.map((m) => {
    const cells = periods.map((p): StatementCell => {
      const list = byMetric.get(m.id) ?? [];
      if (m.kind === "instant") {
        const o = list.find((x) => x.end === p.end);
        return o ? { value: o.value, obs: o } : { value: null };
      }
      if (freq === "annual") {
        const o = list.find((x) => x.end === p.end && x.periodType === "FY");
        return o ? { value: o.value, obs: o } : { value: null };
      }
      if (freq === "quarterly") {
        if (m.unit === "USD/shares" || m.unit === "shares") {
          const o = list.find((x) => x.end === p.end && x.periodType === "Q");
          return o ? { value: o.value, obs: o } : { value: null };
        }
        return quarterValue(m, p.end);
      }
      // LTM: sum of four discrete quarters ending at p.end
      if (m.unit !== "USD") return { value: null, derived: "LTM not computed for per-share / share-count metrics" };
      const allEnds = [...new Set(list.map((x) => x.end))].sort().filter((e) => e <= p.end).reverse();
      const qs: number[] = [];
      for (const e of allEnds) {
        const v = quarterValue(m, e);
        if (v.value === null) break;
        if (qs.length && months(e, allEnds[qs.length - 1] ?? e) > 4) break;
        qs.push(v.value);
        if (qs.length === 4) break;
      }
      if (qs.length < 4) return { value: null };
      return { value: qs.reduce((a, b) => a + b, 0), derived: "Sum of four most recent discrete quarters" };
    });
    return { metric: m, cells };
  });
  return { periods, rows };
}

/** Application-derived metrics (never mixed with reported values). */
export function deriveMetrics(table: StatementTable) {
  const get = (id: string) => table.rows.find((r) => r.metric.id === id)?.cells.map((c) => c.value) ?? table.periods.map(() => null);
  const rev = get("revenue");
  const pretax = get("pretax_income");
  const int = get("interest_expense");
  const da = get("d_and_a");
  const ni = get("net_income");
  const labor = get("labor_expense");
  const opInc = get("operating_income");
  const ebitda = rev.map((_, i) => (pretax[i] !== null && int[i] !== null && da[i] !== null ? pretax[i]! + int[i]! + da[i]! : null));
  const div = (a: (number | null)[], b: (number | null)[]) => a.map((x, i) => (x !== null && b[i] ? x / b[i]! : null));
  const growth = rev.map((x, i) => (i > 0 && x !== null && rev[i - 1] ? x / rev[i - 1]! - 1 : null));
  return {
    ebitda: { label: "EBITDA (pretax + interest + D&A)", values: ebitda, basis: "derived" as Basis },
    ebitdaMargin: { label: "EBITDA margin", values: div(ebitda, rev), basis: "derived" as Basis },
    operatingMargin: { label: "Operating margin", values: div(opInc, rev), basis: "derived" as Basis },
    netMargin: { label: "Net margin", values: div(ni, rev), basis: "derived" as Basis },
    laborPct: { label: "Salaries & benefits % of revenue", values: div(labor, rev), basis: "derived" as Basis },
    revenueGrowth: { label: "Revenue growth (sequential columns)", values: growth, basis: "derived" as Basis },
  };
}
