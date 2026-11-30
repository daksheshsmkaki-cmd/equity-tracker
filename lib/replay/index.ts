import { evaluateRule, type ForecastRef, type Observation, type Rule, type RuleEvaluation } from "@/lib/rule-engine";
import { RuleSchema } from "@/lib/rule-engine";

/**
 * Deterministic historical replay. At each step only information filed on or before the step's asOf
 * date is visible (no look-ahead). Forecast revisions are applied only when approved.
 */

export interface ReplayObservation {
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
}

export interface ReplayForecast {
  id: string;
  pillarId: string;
  metric: string;
  label: string;
  original: number;
  current: number;
  minimum?: number;
  unit: string;
  tolerance: string;
  linkedCell?: string;
}

export interface ReplayManifest {
  id: string;
  company: { ticker: string; name: string; cik: number; sector: string };
  researchDate: string;
  position: { entryDate: string; entryPrice: number | null; entryPriceNote: string; horizonMonths: number; originalReviewDate: string };
  thesis: {
    title: string;
    summary: string;
    marketExpectations: string;
    variantPerception: string;
    risks: string[];
    invalidation: string;
    pillars: { id: string; claim: string; reasoning: string; financialImplication: string; requiredEvidence: string; contradictoryEvidence: string; linkedMetrics: string[]; targetPeriod: string }[];
  };
  forecasts: ReplayForecast[];
  valuation: { method: string; multiple: number; note: string; baseRevenueMetricPeriod: string };
  rules: unknown[];
  catalysts: { id: string; name: string; type: string; description: string; expectedStart: string; expectedEnd: string; linkedMetrics: string[]; linkedRules: string[]; requiredEvidence: string; expectedImpact?: string }[];
  steps: { id: string; asOf: string; title: string; description: string; eventId: string | null }[];
  suggestedRevisions: { afterStep: string; forecastId: string; from: number; to: number; reasoning: string }[];
}

export type AssumptionStatus =
  | "awaiting_data"
  | "on_track"
  | "ahead"
  | "below"
  | "breached"
  | "achieved"
  | "requires_verification"
  | "expired"
  | "superseded";

export interface AssumptionRow {
  forecast: ReplayForecast;
  latest?: ReplayObservation;
  variance: number | null; // in rate points (e.g. 0.0134) or relative
  varianceBps: number | null;
  status: AssumptionStatus;
  history: ReplayObservation[];
}

export interface ReplayAlert {
  id: string; // dedupe key
  ruleId: string;
  ruleName: string;
  severity: Rule["severity"];
  action: Rule["action"];
  stepId: string;
  asOf: string;
  result: "true" | "unknown";
  evidence: RuleEvaluation["evidence"];
}

export type CatalystStage = "pending" | "in_progress" | "event_occurred" | "impact_observed" | "market_recognition_review" | "requires_verification" | "delayed" | "expired";

export interface ReplayState {
  step: ReplayManifest["steps"][number];
  stepIndex: number;
  visible: ReplayObservation[];
  newlyVisible: ReplayObservation[];
  evaluations: (RuleEvaluation & { rule: Rule })[];
  newAlerts: ReplayAlert[];
  allAlerts: ReplayAlert[];
  assumptions: AssumptionRow[];
  catalysts: { catalyst: ReplayManifest["catalysts"][number]; stage: CatalystStage; note: string }[];
  holding: { reviewDate: string; daysRemaining: number; elapsedDays: number; horizonDays: number };
  valuation: ReplayValuation;
  forecasts: ReplayForecast[];
}

export interface ReplayValuation {
  method: string;
  revenueForecast: number | null;
  ebitdaForecast: number | null;
  enterpriseValue: number | null;
  netDebt: number | null;
  shares: number | null;
  perShare: number | null;
  inputs: { label: string; value: number | null; source?: string; basis: string }[];
}

const isQuarter = (p: string) => /^Q[1-4] /.test(p);

/** Quarterly observations keep the metric id; annual observations are namespaced `${metric}_fy`. */
export function toRuleObservations(obs: ReplayObservation[]): Observation[] {
  return obs.map((o) => ({
    metric: isQuarter(o.period) ? o.metric : `${o.metric}_fy`,
    period: o.period,
    periodEnd: o.periodEnd,
    value: o.value,
    unit: o.unit,
    source: o.source,
    sourceLabel: o.sourceLabel,
    filed: o.filed,
    basis: o.basis,
    verification: "verified" as const,
  }));
}

export function visibleAt(obs: ReplayObservation[], asOf: string) {
  return obs.filter((o) => o.filed <= asOf);
}

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

function assumptionRows(forecasts: ReplayForecast[], visible: ReplayObservation[]): AssumptionRow[] {
  return forecasts.map((f) => {
    const history = visible.filter((o) => o.metric === f.metric && isQuarter(o.period) && o.periodEnd >= "2024-01-01").sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
    const latest = history.at(-1);
    if (!latest) return { forecast: f, variance: null, varianceBps: null, status: "awaiting_data", history };
    const variance = latest.value - f.current;
    const varianceBps = variance * 10000;
    let status: AssumptionStatus = "on_track";
    if (f.metric === "labor_pct_revenue") {
      // lower is better
      const last2 = history.slice(-2);
      if (last2.length === 2 && last2.every((o) => o.value <= f.current)) status = "achieved";
      else status = latest.value <= f.current ? "on_track" : latest.value > f.current + 0.005 ? "breached" : "below";
    } else if (f.metric === "ebitda_margin_derived") {
      status = varianceBps < -100 ? "breached" : varianceBps < 0 ? "below" : varianceBps > 50 ? "ahead" : "on_track";
    } else if (f.metric === "revenue_growth_yoy") {
      status = varianceBps < -300 ? "breached" : varianceBps < 0 ? "below" : varianceBps > 100 ? "ahead" : "on_track";
    } else {
      status = f.minimum !== undefined && latest.value < f.minimum ? "breached" : latest.value < f.current ? "below" : latest.value > f.current * 1.1 ? "ahead" : "on_track";
    }
    return { forecast: f, latest, variance, varianceBps, status, history };
  });
}

function latestInstant(visible: ReplayObservation[], metric: string) {
  return visible.filter((o) => o.metric === metric).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd) || b.filed.localeCompare(a.filed))[0];
}

function valuation(m: ReplayManifest, visible: ReplayObservation[], forecasts: ReplayForecast[]): ReplayValuation {
  const baseRev = visible.find((o) => o.metric === "revenue" && o.period === m.valuation.baseRevenueMetricPeriod);
  const growth = forecasts.find((f) => f.metric === "revenue_growth_yoy")?.current ?? null;
  const margin = forecasts.find((f) => f.metric === "ebitda_margin_derived")?.current ?? null;
  const debt = latestInstant(visible, "long_term_debt");
  const cash = latestInstant(visible, "cash");
  const shares = visible.filter((o) => o.metric === "diluted_shares").sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0];
  const revenueForecast = baseRev && growth !== null ? baseRev.value * (1 + growth) : null;
  const ebitdaForecast = revenueForecast !== null && margin !== null ? revenueForecast * margin : null;
  const ev = ebitdaForecast !== null ? ebitdaForecast * m.valuation.multiple : null;
  const netDebt = debt && cash ? debt.value - cash.value : null;
  const perShare = ev !== null && netDebt !== null && shares ? (ev - netDebt) / shares.value : null;
  return {
    method: m.valuation.method,
    revenueForecast,
    ebitdaForecast,
    enterpriseValue: ev,
    netDebt,
    shares: shares?.value ?? null,
    perShare,
    inputs: [
      { label: `${m.valuation.baseRevenueMetricPeriod} revenue (reported)`, value: baseRev?.value ?? null, source: baseRev?.source, basis: "reported" },
      { label: "Revenue growth forecast (approved)", value: growth, basis: "analyst assumption" },
      { label: "Derived EBITDA margin forecast (approved)", value: margin, basis: "analyst assumption" },
      { label: "EV / EBITDA multiple", value: m.valuation.multiple, basis: "illustrative analyst assumption" },
      { label: `Long-term debt (${debt?.period ?? "n/a"})`, value: debt?.value ?? null, source: debt?.source, basis: "reported" },
      { label: `Cash (${cash?.period ?? "n/a"})`, value: cash?.value ?? null, source: cash?.source, basis: "reported" },
      { label: `Diluted shares (${shares?.period ?? "n/a"})`, value: shares?.value ?? null, source: shares?.source, basis: "reported" },
    ],
  };
}

function catalystStage(c: ReplayManifest["catalysts"][number], asOf: string, rows: AssumptionRow[], visible: ReplayObservation[]): { stage: CatalystStage; note: string } {
  if (c.type === "financial_target") {
    const row = rows.find((r) => c.linkedMetrics.includes(r.forecast.metric));
    if (row?.status === "achieved")
      return { stage: "impact_observed", note: "Target met in two consecutive quarters (economic impact observed). Market recognition cannot be assessed without authorised price data." };
    if (asOf > c.expectedEnd) return { stage: "delayed", note: "Expected window passed without meeting the target." };
    return { stage: asOf >= c.expectedStart ? "in_progress" : "pending", note: "Awaiting quarterly evidence." };
  }
  if (c.type === "earnings") {
    const fy = visible.find((o) => o.metric === "revenue_growth_yoy" && o.period === "FY2024");
    if (fy) return { stage: fy.value >= 0.06 ? "impact_observed" : "event_occurred", note: `FY2024 revenue growth ${(fy.value * 100).toFixed(2)}% reported (${fy.filed}).` };
    if (asOf > c.expectedEnd) return { stage: "delayed", note: "Annual report not yet observed after expected window." };
    return { stage: asOf >= c.expectedStart ? "in_progress" : "pending", note: "Awaiting FY2024 10-K." };
  }
  // regulatory: no source integration — never auto-confirmed
  if (asOf > c.expectedEnd) return { stage: "requires_verification", note: "Expected window has passed. No CMS source integration exists, so occurrence and impact must be verified and attached by the analyst." };
  return { stage: asOf >= c.expectedStart ? "in_progress" : "pending", note: "Expected window has not passed." };
}

export function runReplay(m: ReplayManifest, observations: ReplayObservation[], stepIndex: number, approvedRevisions: Record<string, number> = {}): ReplayState {
  const rules = m.rules.map((r) => RuleSchema.parse(r));
  const allAlerts: ReplayAlert[] = [];
  const seen = new Set<string>();
  let state: ReplayState | null = null;
  let prevVisible: ReplayObservation[] = [];
  for (let i = 0; i <= stepIndex; i++) {
    const step = m.steps[i];
    // approved revisions take effect from the step after they were suggested
    const forecasts = m.forecasts.map((f) => {
      const rev = m.suggestedRevisions.find((r) => r.forecastId === f.id && approvedRevisions[`${r.afterStep}:${r.forecastId}`] !== undefined);
      const revStep = rev ? m.steps.findIndex((s) => s.id === rev.afterStep) : -1;
      if (rev && revStep >= 0 && i > revStep) return { ...f, current: approvedRevisions[`${rev.afterStep}:${rev.forecastId}`] };
      return f;
    });
    const visible = visibleAt(observations, step.asOf);
    const newlyVisible = visible.filter((o) => !prevVisible.includes(o));
    const ruleObs = toRuleObservations(visible);
    const fRefs: ForecastRef[] = forecasts.map((f) => ({ metric: f.metric, original: f.original, current: f.current, minimum: f.minimum, unit: f.unit }));
    const evaluations = rules
      .filter((r) => r.enabled)
      .map((rule) => ({
        rule,
        ...evaluateRule(rule, {
          asOf: step.asOf,
          observations: ruleObs,
          forecasts: fRefs,
          dates: { review_date: m.position.originalReviewDate },
          price: null,
          events: [],
        }),
      }));
    const newAlerts: ReplayAlert[] = [];
    for (const e of evaluations) {
      if (e.result !== true) continue;
      // duplicate alert prevention; "achieved" confirmations alert once per rule
      const key = e.rule.action === "mark_achieved" ? `${e.rule.id}|achieved` : e.dedupeKey;
      if (seen.has(key)) continue;
      seen.add(key);
      const a: ReplayAlert = { id: e.dedupeKey, ruleId: e.rule.id, ruleName: e.rule.name, severity: e.rule.severity, action: e.rule.action, stepId: step.id, asOf: step.asOf, result: "true", evidence: e.evidence };
      newAlerts.push(a);
      allAlerts.push(a);
    }
    const rows = assumptionRows(forecasts, visible);
    const horizonDays = days(m.position.entryDate, m.position.originalReviewDate);
    state = {
      step,
      stepIndex: i,
      visible,
      newlyVisible,
      evaluations,
      newAlerts,
      allAlerts: [...allAlerts],
      assumptions: rows,
      catalysts: m.catalysts.map((c) => ({ catalyst: c, ...catalystStage(c, step.asOf, rows, visible) })),
      holding: {
        reviewDate: m.position.originalReviewDate,
        daysRemaining: days(step.asOf, m.position.originalReviewDate),
        elapsedDays: Math.max(0, days(m.position.entryDate, step.asOf)),
        horizonDays,
      },
      valuation: valuation(m, visible, forecasts),
      forecasts,
    };
    prevVisible = visible;
  }
  return state!;
}
