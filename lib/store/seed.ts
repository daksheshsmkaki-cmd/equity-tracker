import companiesJson from "@/fixtures/synthetic/companies.json";
import thesesJson from "@/fixtures/synthetic/investment_theses.json";
import rulesJson from "@/fixtures/synthetic/monitoring_rules.json";
import catalystsJson from "@/fixtures/synthetic/catalysts.json";
import obsJson from "@/fixtures/synthetic/financial_observations.json";
import hcaSources from "@/fixtures/historical/sources.json";
import { RuleSchema } from "@/lib/rule-engine";
import type { Catalyst, CoverageRecord, Forecast, MetricObservation, SourceDoc, Thesis, WorkspaceData } from "./types";

export const SAMPLE_WORKBOOKS = [
  { id: "wb-master", name: "Master_Demonstration_Model.xlsx", ticker: "SYN.MHP" },
  { id: "wb-healthcare", name: "Healthcare_Operating_Model.xlsx", ticker: "SYN.MHP" },
  { id: "wb-dcf", name: "DCF_Valuation.xlsx" },
  { id: "wb-3s", name: "Three_Statement_Model.xlsx" },
  { id: "wb-comps", name: "Trading_Comparables.xlsx" },
  { id: "wb-scen", name: "Scenario_Analysis.xlsx" },
];

export const REAL_COMPANIES = [
  { ticker: "HCA", name: "HCA Healthcare, Inc.", cik: 860730, sector: "Healthcare", industry: "Hospitals" },
  { ticker: "UHS", name: "Universal Health Services, Inc.", cik: 352915, sector: "Healthcare", industry: "Hospitals" },
  { ticker: "THC", name: "Tenet Healthcare Corporation", cik: 70318, sector: "Healthcare", industry: "Hospitals" },
  { ticker: "CYH", name: "Community Health Systems, Inc.", cik: 1108109, sector: "Healthcare", industry: "Hospitals" },
];

export function seedWorkspace(): WorkspaceData {
  const t = thesesJson.theses[0];
  const now = "2026-11-29";
  const content = {
    title: t.title,
    summary: t.summary,
    marketExpectations: t.marketExpectations,
    variantPerception: t.variantPerception,
    risks: t.risks,
    invalidation: t.invalidation,
    exitCriteria: "Exit review if the price target is reached on fresh data, the invalidation condition is met, or the holding period expires.",
    initialPriceTarget: t.initialPriceTarget,
    expectedReturn: t.position.entryPrice ? t.initialPriceTarget / t.position.entryPrice - 1 : null,
    pillars: t.pillars.map((p) => ({ ...p })),
  };
  const thesis: Thesis = {
    id: t.id,
    ticker: t.company,
    status: "approved",
    createdAt: t.investmentDate,
    investmentDate: t.investmentDate,
    baseline: { version: 1, at: t.investmentDate, reason: "Initial approval", content, currentPriceTarget: t.initialPriceTarget },
    versions: [{ version: 1, at: t.investmentDate, reason: "Initial approval", content, currentPriceTarget: t.initialPriceTarget }],
    draft: content,
    currentPriceTarget: t.currentPriceTarget,
    position: { ...t.position, extensions: [] },
    dataBasis: "synthetic",
  };
  const forecasts: Forecast[] = thesesJson.forecasts.map((f) => ({ ...f, frequency: "quarterly", revisions: [] }));
  const coverage: CoverageRecord[] = [
    ...companiesJson.companies
      .filter((c) => !c.benchmark)
      .map((c): CoverageRecord => ({
        ticker: c.ticker,
        name: c.name,
        sector: c.sector,
        industry: c.industry,
        status: c.ticker === "SYN.MHP" ? "active" : c.ticker === "SYN.SUM" ? "research" : c.ticker === "SYN.LAK" ? "archived" : "screening",
        positionStatus: c.ticker === "SYN.MHP" ? "active" : "none",
        addedAt: "2025-11-01",
        dataBasis: "synthetic",
      })),
    ...REAL_COMPANIES.map((c, i): CoverageRecord => ({ ticker: c.ticker, name: c.name, sector: c.sector, industry: c.industry, status: i === 0 ? "monitoring" : "screening", positionStatus: "none", addedAt: "2026-11-01", dataBasis: "sec", cik: c.cik })),
  ];
  const catalysts: Catalyst[] = catalystsJson.catalysts.map((c) => ({
    id: c.id,
    ticker: c.company,
    thesisId: c.thesisId,
    name: c.name,
    type: c.type,
    expectedStart: c.expectedStart,
    expectedEnd: c.expectedEnd,
    status: c.status as Catalyst["status"],
    stages: { marketRecognition: "not_assessed" },
    requiredEvidence: c.requiredEvidence,
    linkedMetrics: c.linkedMetrics,
    expectedImpact: c.expectedImpact,
    history: [{ at: "2025-11-24", status: "identified", note: "Identified at thesis approval" }],
  }));
  const sources: SourceDoc[] = hcaSources.filings.map((f) => ({
    id: `src-${f.id}`,
    ticker: "HCA",
    title: f.title,
    publisher: f.publisher,
    publishedAt: f.filed,
    retrievedAt: hcaSources.retrievedAt,
    type: "sec_filing",
    url: f.indexUrl,
    accession: f.accessionNumber,
    excerpts: [],
    untrusted: true,
  }));
  sources.push({
    id: "src-mhp-model",
    ticker: "SYN.MHP",
    title: "Master_Demonstration_Model.xlsx (synthetic)",
    publisher: "Equity Tracker sample generator",
    retrievedAt: now,
    type: "workbook",
    excerpts: [{ id: "ex-1", text: "FY2026E same-facility visit growth input 3.0% (Assumptions!F10)." }],
    untrusted: false,
  });
  return {
    version: 1,
    mode: "demo",
    coverage,
    theses: [thesis],
    forecasts,
    rules: rulesJson.rules.map((r) => RuleSchema.parse(r)),
    observations: obsJson.observations as MetricObservation[],
    kpis: [
      { id: "kpi-mhp-visits", ticker: "SYN.MHP", metric: "same_facility_visit_growth", label: "Same-facility visit growth", unit: "%", frequency: "quarterly", disclosed: true },
      { id: "kpi-mhp-fac", ticker: "SYN.MHP", metric: "facilities", label: "Facilities (end of period)", unit: "count", frequency: "annual", disclosed: true },
      { id: "kpi-mhp-mix", ticker: "SYN.MHP", metric: "inpatient_mix", label: "Inpatient admission mix", unit: "%", frequency: "annual", disclosed: true },
      { id: "kpi-hca-adm", ticker: "HCA", metric: "equivalent_admissions_growth", label: "Same-facility equivalent admissions growth", unit: "%", frequency: "quarterly", disclosed: false, diligenceQuestion: "Extract same-facility equivalent admissions growth from each 10-Q MD&A; not available as an XBRL fact." },
    ],
    alerts: [],
    catalysts,
    notes: [
      { id: "n1", ticker: "SYN.MHP", title: "Q3 2026: visit growth deceleration", body: "Synthetic Q3 2026 visit growth 2.1% vs 3.0% forecast. Check whether new-facility ramp is cannibalising mature sites.", kind: "question", tags: ["volume", "diligence"], createdAt: "2026-11-05" },
      { id: "n2", ticker: "HCA", title: "Labour ratio framing", body: "Track salaries & benefits / revenue quarterly from XBRL (LaborAndRelatedExpense / Revenues). Contract-labour disclosure is MD&A text only.", kind: "observation", tags: ["labor", "kpi"], createdAt: "2026-11-02" },
    ],
    sources,
    evidence: [],
    workbooks: [],
    mappings: [],
    scenarios: [],
    syncs: [],
    manualPrices: {},
    comps: {
      "SYN.MHP": {
        peers: ["SYN.CRS", "SYN.BAY", "SYN.SUM", "SYN.LAK", "SYN.PIN"],
        reasons: {
          "SYN.CRS": "Acute-care hospital operator; similar payer mix and labour intensity (fictional).",
          "SYN.BAY": "Regional system; higher Medicaid exposure makes it a downside reference (fictional).",
          "SYN.SUM": "Outpatient / surgical focus; growth comparison for the outpatient build-out (fictional).",
          "SYN.LAK": "Levered operator; included for leverage contrast, often excluded as an outlier (fictional).",
          "SYN.PIN": "Behavioural / post-acute; margin ceiling reference (fictional).",
        },
        excluded: [],
      },
      HCA: { peers: ["UHS", "THC", "CYH"], reasons: { UHS: "Acute-care and behavioural hospitals; US for-profit operator.", THC: "Acute-care hospitals plus ambulatory surgery (USPI).", CYH: "Non-urban acute-care hospitals; higher leverage." }, excluded: [] },
    },
    settings: { allowModelDataToClaude: false, allowResearchToClaude: true, theme: "dark", emailAlerts: false },
    postmortems: [],
    reviews: [],
  };
}
