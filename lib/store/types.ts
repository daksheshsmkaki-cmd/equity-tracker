import type { Rule } from "@/lib/rule-engine";

export type CoverageStatus = "screening" | "research" | "monitoring" | "active" | "under_review" | "archived" | "exited";
export const COVERAGE_STATUS_LABEL: Record<CoverageStatus, string> = {
  screening: "Screening",
  research: "Research in progress",
  monitoring: "Monitoring",
  active: "Active investment",
  under_review: "Under review",
  archived: "Archived",
  exited: "Exited",
};

export type DataBasis = "synthetic" | "sec" | "manual";

export interface CoverageRecord {
  ticker: string;
  name: string;
  sector: string;
  industry?: string;
  status: CoverageStatus;
  /** Research coverage is not a holding: positionStatus tracks an actual (or illustrative) position separately */
  positionStatus: "none" | "active" | "exited";
  addedAt: string;
  dataBasis: DataBasis;
  cik?: number;
}

export interface Pillar {
  id: string;
  claim: string;
  reasoning?: string;
  financialImplication?: string;
  requiredEvidence?: string;
  contradictoryEvidence?: string;
  linkedMetric?: string;
  linkedCell?: string;
  linkedCatalysts?: string[];
  targetPeriod?: string;
  invalidation?: string;
}

export interface PositionPlan {
  entryDate: string;
  entryPrice: number | null;
  horizonMonths: number;
  originalReviewDate: string;
  currentReviewDate: string;
  extensions: { at: string; from: string; to: string; reason: string }[];
  exit?: { date: string; price: number | null; reasoning: string };
}

export interface ThesisContent {
  title: string;
  summary: string;
  marketExpectations: string;
  variantPerception: string;
  risks: string[];
  invalidation: string;
  exitCriteria: string;
  initialPriceTarget: number | null;
  expectedReturn: number | null;
  pillars: Pillar[];
}

export interface ThesisVersion {
  version: number;
  at: string;
  reason: string;
  content: ThesisContent;
  currentPriceTarget: number | null;
}

export interface Thesis {
  id: string;
  ticker: string;
  status: "draft" | "approved" | "under_review" | "closed";
  createdAt: string;
  investmentDate: string;
  /** Immutable snapshot saved at approval. Never rewritten. */
  baseline: ThesisVersion | null;
  versions: ThesisVersion[];
  draft: ThesisContent;
  currentPriceTarget: number | null;
  position: PositionPlan | null;
  dataBasis: DataBasis;
}

export interface Forecast {
  id: string;
  thesisId: string;
  pillarId?: string;
  metric: string;
  label: string;
  original: number;
  current: number;
  minimum?: number;
  unit: string;
  frequency: "quarterly" | "annual";
  targetPeriod?: string;
  tolerance?: string;
  linkedCell?: string;
  workbookId?: string;
  revisions: { at: string; from: number; to: number; reason: string; source: "analyst" | "claude_suggestion"; approved: boolean }[];
}

export interface MetricObservation {
  company: string;
  metric: string;
  period: string;
  periodEnd: string;
  value: number;
  unit: string;
  filed: string;
  source: string;
  basis: "reported" | "derived" | "company_adjusted" | "manual" | "synthetic";
  verification?: "verified" | "unverified" | "requires_verification";
  note?: string;
}

export interface KpiDefinition {
  id: string;
  ticker: string;
  metric: string;
  label: string;
  unit: string;
  frequency: "quarterly" | "annual";
  disclosed: boolean;
  diligenceQuestion?: string;
}

export type AlertCategory =
  | "disclosure"
  | "earnings"
  | "earnings_variance"
  | "assumption_breach"
  | "target_achieved"
  | "guidance_change"
  | "contradictory_evidence"
  | "valuation_review"
  | "catalyst_progress"
  | "catalyst_delayed"
  | "holding_period_near"
  | "holding_period_expired"
  | "price_target"
  | "verification_required"
  | "sync_failure";

export interface Alert {
  id: string;
  dedupeKey: string;
  ticker: string;
  severity: "info" | "low" | "medium" | "high";
  category: AlertCategory;
  title: string;
  explanation: string;
  expected?: string;
  actual?: string;
  period?: string;
  source?: string;
  assumptionId?: string;
  ruleId?: string;
  thesisId?: string;
  suggestedAction: string;
  createdAt: string;
  status: "unread" | "read" | "acknowledged" | "resolved" | "snoozed";
  snoozedUntil?: string;
  delivery?: { channel: "in_app" | "email"; status: "delivered" | "not_configured" | "failed"; at: string }[];
}

export type CatalystStatus = "identified" | "pending" | "in_progress" | "delayed" | "event_occurred" | "impact_observed" | "market_review" | "invalidated" | "expired";

export interface Catalyst {
  id: string;
  ticker: string;
  thesisId?: string;
  name: string;
  type: string;
  description?: string;
  expectedStart: string;
  expectedEnd: string;
  status: CatalystStatus;
  stages: { eventOccurred?: string; impactObserved?: string; marketRecognition?: "not_assessed" | "under_review" | "recognised" | "not_recognised" };
  requiredEvidence?: string;
  linkedMetrics: string[];
  linkedRules?: string[];
  expectedImpact?: string;
  sourceIds?: string[];
  history: { at: string; status: CatalystStatus; note: string }[];
}

export interface Note {
  id: string;
  ticker?: string;
  title: string;
  body: string;
  kind: "note" | "question" | "management" | "observation" | "risk" | "task";
  tags: string[];
  createdAt: string;
  done?: boolean;
}

export interface SourceDoc {
  id: string;
  ticker?: string;
  title: string;
  publisher: string;
  publishedAt?: string;
  retrievedAt: string;
  type: "sec_filing" | "earnings_release" | "presentation" | "regulatory" | "upload" | "transcript" | "note" | "url" | "workbook";
  url?: string;
  accession?: string;
  excerpts: { id: string; text: string; page?: number }[];
  untrusted: boolean;
}

export interface EvidenceItem {
  id: string;
  ticker: string;
  sourceId?: string;
  excerptId?: string;
  summary: string;
  classification: "supporting" | "contradictory" | "neutral" | "inconclusive";
  link: { type: "pillar" | "forecast" | "catalyst" | "observation" | "valuation"; id: string };
  createdAt: string;
}

export interface WorkbookRecord {
  id: string;
  name: string;
  origin: "sample" | "upload";
  ticker?: string;
  size: number;
  sha256: string;
  uploadedAt: string;
  sampleUrl?: string;
  lastOpenedAt?: string;
}

export interface MappedAssumption {
  key: string;
  label: string;
  period?: string;
  category: string;
  valueType: "percent" | "multiple" | "currency" | "number" | "integer";
  original: number;
  min: number;
  max: number;
  step: number;
  confirmed: boolean;
  source: "heuristic" | "claude" | "analyst";
  confidence: number;
  namedRange?: string;
}

export interface WorkbookMapping {
  workbookId: string;
  assumptions: MappedAssumption[];
  outputs: string[];
  series: string[];
  confirmedAt?: string;
}

export interface ScenarioRecord {
  id: string;
  workbookId: string;
  name: string;
  kind: "original" | "bear" | "base" | "bull" | "custom";
  edits: Record<string, number>;
  outputs: Record<string, number | null>;
  calculatedAt: string;
  reasoning: string;
  claudeSuggestion?: string;
  status: "draft" | "approved" | "rejected";
  exports: { at: string; kind: "modified_workbook" | "scenario_workbook" }[];
  parentId?: string;
}

export interface SyncRecord {
  id: string;
  at: string;
  kind: "manual" | "scheduled" | "demo_local";
  status: "success" | "partial" | "failed";
  details: string[];
  newDisclosures: number;
  alertsCreated: number;
}

export interface WorkspaceData {
  version: number;
  mode: "demo" | "private";
  coverage: CoverageRecord[];
  theses: Thesis[];
  forecasts: Forecast[];
  rules: Rule[];
  observations: MetricObservation[];
  kpis: KpiDefinition[];
  alerts: Alert[];
  catalysts: Catalyst[];
  notes: Note[];
  sources: SourceDoc[];
  evidence: EvidenceItem[];
  workbooks: WorkbookRecord[];
  mappings: WorkbookMapping[];
  scenarios: ScenarioRecord[];
  syncs: SyncRecord[];
  manualPrices: Record<string, { price: number; asOf: string; source: string }>;
  comps: Record<string, { peers: string[]; reasons: Record<string, string>; excluded: string[] }>;
  settings: { allowModelDataToClaude: boolean; allowResearchToClaude: boolean; theme: "dark" | "light"; emailAlerts: boolean };
  postmortems: { id: string; thesisId: string; createdAt: string; body: string }[];
  reviews: { id: string; ticker: string; createdAt: string; markdown: string }[];
}
