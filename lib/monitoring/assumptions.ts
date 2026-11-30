import type { Forecast, MetricObservation, WorkspaceData } from "@/lib/store/types";

export type AssumptionStatus = "awaiting_data" | "on_track" | "ahead" | "below" | "breached" | "achieved" | "requires_verification" | "expired" | "superseded";

export const STATUS_LABEL: Record<AssumptionStatus, string> = {
  awaiting_data: "Awaiting data",
  on_track: "On track",
  ahead: "Ahead of expectations",
  below: "Below expectations",
  breached: "Threshold breached",
  achieved: "Target achieved",
  requires_verification: "Requires verification",
  expired: "Expired",
  superseded: "Superseded",
};

export const STATUS_TONE: Record<AssumptionStatus, "pos" | "neg" | "warn" | "muted" | "chart"> = {
  awaiting_data: "muted",
  on_track: "pos",
  ahead: "pos",
  below: "warn",
  breached: "neg",
  achieved: "pos",
  requires_verification: "warn",
  expired: "muted",
  superseded: "muted",
};

export interface AssumptionView {
  forecast: Forecast;
  latest?: MetricObservation;
  history: MetricObservation[];
  varianceBps: number | null;
  status: AssumptionStatus;
  ruleIds: string[];
}

/** Lower-is-better metrics invert the variance direction. */
const LOWER_IS_BETTER = /labor_pct|cost|days|leverage|dso/;

export function assumptionView(data: Pick<WorkspaceData, "observations" | "rules">, f: Forecast, ticker: string): AssumptionView {
  const history = data.observations.filter((o) => o.company === ticker && o.metric === f.metric && /^Q/.test(o.period)).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  const latest = history.at(-1);
  const ruleIds = data.rules.filter((r) => r.assumptionId === f.id).map((r) => r.id);
  if (!latest) return { forecast: f, history, varianceBps: null, status: "awaiting_data", ruleIds };
  if (latest.verification === "requires_verification") return { forecast: f, latest, history, varianceBps: null, status: "requires_verification", ruleIds };
  const raw = (latest.value - f.current) * 10000;
  const v = LOWER_IS_BETTER.test(f.metric) ? -raw : raw;
  // tolerance: use the linked rule's bps threshold where present, else 100 bps
  const rule = data.rules.find((r) => r.assumptionId === f.id && r.condition.kind === "variance");
  const thr = rule && rule.condition.kind === "variance" && rule.condition.mode === "bps" ? Math.abs(rule.condition.threshold) : 100;
  const status: AssumptionStatus = v < -thr ? "breached" : v < 0 ? "below" : v > thr / 2 ? "ahead" : "on_track";
  return { forecast: f, latest, history, varianceBps: raw, status, ruleIds };
}

export function assumptionCounts(views: AssumptionView[]) {
  return {
    supported: views.filter((v) => ["on_track", "ahead", "achieved"].includes(v.status)).length,
    breached: views.filter((v) => v.status === "breached").length,
    unresolved: views.filter((v) => ["below", "requires_verification"].includes(v.status)).length,
    untested: views.filter((v) => v.status === "awaiting_data").length,
  };
}
