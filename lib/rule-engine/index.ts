import { z } from "zod";

/**
 * Structured investment-logic rules evaluated with three-valued logic (true / false / unknown).
 * Rules are data, validated with zod — user input is never executed as code.
 */

export type Tri = true | false | "unknown";

export const ComparatorSchema = z.enum(["gt", "gte", "lt", "lte", "eq"]);
export type Comparator = z.infer<typeof ComparatorSchema>;

export const TargetSchema = z.union([
  z.object({ kind: z.literal("const"), value: z.number() }),
  z.object({ kind: z.literal("forecast"), which: z.enum(["original", "current", "minimum"]) }),
]);

const base = {
  metric: z.string().min(1),
  maxAgeDays: z.number().int().positive().optional(),
};

export type Condition =
  | { kind: "compare"; metric: string; op: Comparator; target: z.infer<typeof TargetSchema>; maxAgeDays?: number }
  | {
      kind: "variance";
      metric: string;
      against: "original" | "current";
      mode: "pct" | "bps" | "abs";
      op: Comparator;
      threshold: number;
      maxAgeDays?: number;
    }
  | {
      kind: "change";
      metric: string;
      vs: "prior_period" | "prior_year";
      mode: "pct" | "bps" | "abs";
      op: Comparator;
      threshold: number;
      maxAgeDays?: number;
    }
  | { kind: "consecutive"; periods: number; condition: Condition }
  | { kind: "date"; field: "holding_period_end" | "catalyst_due" | "review_date"; op: "passed" | "within_days"; days?: number; refId?: string }
  | { kind: "price_target"; op: "gte" | "lte"; maxStalenessDays: number }
  | { kind: "event"; eventType: string; sinceDays?: number }
  | { kind: "and"; conditions: Condition[] }
  | { kind: "or"; conditions: Condition[] };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ kind: z.literal("compare"), ...base, op: ComparatorSchema, target: TargetSchema }),
    z.object({
      kind: z.literal("variance"),
      ...base,
      against: z.enum(["original", "current"]),
      mode: z.enum(["pct", "bps", "abs"]),
      op: ComparatorSchema,
      threshold: z.number(),
    }),
    z.object({
      kind: z.literal("change"),
      ...base,
      vs: z.enum(["prior_period", "prior_year"]),
      mode: z.enum(["pct", "bps", "abs"]),
      op: ComparatorSchema,
      threshold: z.number(),
    }),
    z.object({ kind: z.literal("consecutive"), periods: z.number().int().min(2).max(12), condition: ConditionSchema }),
    z.object({
      kind: z.literal("date"),
      field: z.enum(["holding_period_end", "catalyst_due", "review_date"]),
      op: z.enum(["passed", "within_days"]),
      days: z.number().int().nonnegative().optional(),
      refId: z.string().optional(),
    }),
    z.object({ kind: z.literal("price_target"), op: z.enum(["gte", "lte"]), maxStalenessDays: z.number().int().positive() }),
    z.object({ kind: z.literal("event"), eventType: z.string().min(1), sinceDays: z.number().int().positive().optional() }),
    z.object({ kind: z.literal("and"), conditions: z.array(ConditionSchema).min(1) }),
    z.object({ kind: z.literal("or"), conditions: z.array(ConditionSchema).min(1) }),
  ]) as z.ZodType<Condition>,
);

export const RuleActionSchema = z.enum([
  "thesis_review",
  "model_review",
  "mark_achieved",
  "verify_catalyst",
  "investment_review",
  "exit_review",
  "valuation_review",
]);

export const RuleSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  companyId: z.string(),
  thesisId: z.string().optional(),
  assumptionId: z.string().optional(),
  condition: ConditionSchema,
  action: RuleActionSchema,
  severity: z.enum(["info", "low", "medium", "high"]),
  enabled: z.boolean(),
});
export type Rule = z.infer<typeof RuleSchema>;

export interface Observation {
  metric: string;
  /** Reporting period label, e.g. "Q2 FY2023" or "FY2023" */
  period: string;
  periodEnd: string; // ISO date
  value: number;
  unit: string;
  source: string; // URL or reference
  sourceLabel?: string;
  filed: string; // ISO date the information became public
  basis?: "reported" | "company_adjusted" | "derived" | "manual";
  verification?: "verified" | "unverified" | "requires_verification";
}

export interface ForecastRef {
  metric: string;
  period?: string; // target period; undefined = applies to any period
  original: number;
  current: number;
  minimum?: number;
  unit: string;
}

export interface RuleContext {
  asOf: string; // ISO date — only information filed on/before this date is visible
  observations: Observation[];
  forecasts: ForecastRef[];
  dates?: { holding_period_end?: string; review_date?: string; catalysts?: Record<string, string> };
  price?: { value: number; timestamp: string; target: number } | null;
  events?: { type: string; date: string; description: string; source?: string }[];
  defaultMaxAgeDays?: number;
}

export interface Evidence {
  condition: string;
  expected?: string;
  actual?: string;
  period?: string;
  source?: string;
  timestamp?: string;
  note?: string;
}

export interface EvalResult {
  result: Tri;
  evidence: Evidence[];
}

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;

function cmp(a: number, op: Comparator, b: number): boolean {
  const eps = 1e-12;
  switch (op) {
    case "gt":
      return a > b + eps;
    case "gte":
      return a >= b - eps;
    case "lt":
      return a < b - eps;
    case "lte":
      return a <= b + eps;
    case "eq":
      return Math.abs(a - b) <= eps;
  }
}

const OP_TEXT: Record<Comparator, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=" };

export function and3(values: Tri[]): Tri {
  if (values.some((v) => v === false)) return false;
  if (values.some((v) => v === "unknown")) return "unknown";
  return true;
}

export function or3(values: Tri[]): Tri {
  if (values.some((v) => v === true)) return true;
  if (values.some((v) => v === "unknown")) return "unknown";
  return false;
}

/** Visible observations of a metric, newest period first, restricted to information public as of ctx.asOf. */
export function visibleSeries(ctx: RuleContext, metric: string): Observation[] {
  const byPeriod = new Map<string, Observation>();
  for (const o of ctx.observations) {
    if (o.metric !== metric || o.filed > ctx.asOf) continue;
    const prev = byPeriod.get(o.period);
    // restatements: the most recently filed value known as of asOf wins
    if (!prev || o.filed > prev.filed) byPeriod.set(o.period, o);
  }
  return [...byPeriod.values()].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
}

function forecastFor(ctx: RuleContext, metric: string, period: string | undefined): ForecastRef | undefined {
  return (
    ctx.forecasts.find((f) => f.metric === metric && f.period === period) ?? ctx.forecasts.find((f) => f.metric === metric && !f.period)
  );
}

function fmt(v: number, unit: string): string {
  if (unit === "%") return `${(v * 100).toFixed(2)}%`;
  if (unit === "bps") return `${v.toFixed(0)} bps`;
  if (unit === "x") return `${v.toFixed(2)}x`;
  if (unit.startsWith("USD")) return `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${unit}`;
  return `${v.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${unit}`;
}

function describe(c: Condition): string {
  switch (c.kind) {
    case "compare":
      return `${c.metric} ${OP_TEXT[c.op]} ${c.target.kind === "const" ? c.target.value : `${c.target.which} forecast`}`;
    case "variance":
      return `${c.metric} vs ${c.against} forecast ${OP_TEXT[c.op]} ${c.threshold}${c.mode === "pct" ? "%" : c.mode === "bps" ? " bps" : ""}`;
    case "change":
      return `${c.metric} change vs ${c.vs.replace("_", " ")} ${OP_TEXT[c.op]} ${c.threshold}${c.mode === "pct" ? "%" : c.mode === "bps" ? " bps" : ""}`;
    case "consecutive":
      return `${describe(c.condition)} for ${c.periods} consecutive periods`;
    case "date":
      return c.op === "passed" ? `${c.field.replace(/_/g, " ")} has passed` : `${c.field.replace(/_/g, " ")} within ${c.days} days`;
    case "price_target":
      return `share price ${c.op === "gte" ? "≥" : "≤"} price target (data ≤ ${c.maxStalenessDays}d old)`;
    case "event":
      return `${c.eventType} event identified`;
    case "and":
      return c.conditions.map(describe).join(" AND ");
    case "or":
      return c.conditions.map(describe).join(" OR ");
  }
}

function evalOnObservation(c: Extract<Condition, { metric: string }>, ctx: RuleContext, series: Observation[], idx: number): EvalResult {
  const obs = series[idx];
  const desc = describe(c);
  if (!obs) return { result: "unknown", evidence: [{ condition: desc, note: `No ${c.metric} observation available as of ${ctx.asOf}` }] };
  const maxAge = c.maxAgeDays ?? ctx.defaultMaxAgeDays;
  if (idx === 0 && maxAge !== undefined && days(obs.filed, ctx.asOf) > maxAge)
    return {
      result: "unknown",
      evidence: [{ condition: desc, actual: fmt(obs.value, obs.unit), period: obs.period, source: obs.source, timestamp: obs.filed, note: `Latest observation is stale (> ${maxAge} days)` }],
    };
  const ev: Evidence = { condition: desc, actual: fmt(obs.value, obs.unit), period: obs.period, source: obs.source, timestamp: obs.filed };
  if (c.kind === "compare") {
    let target: number | undefined;
    if (c.target.kind === "const") target = c.target.value;
    else {
      const f = forecastFor(ctx, c.metric, obs.period);
      target = c.target.which === "minimum" ? f?.minimum : f?.[c.target.which];
    }
    if (target === undefined) return { result: "unknown", evidence: [{ ...ev, note: "No forecast available for comparison" }] };
    ev.expected = `${OP_TEXT[c.op]} ${fmt(target, obs.unit)}`;
    return { result: cmp(obs.value, c.op, target), evidence: [ev] };
  }
  if (c.kind === "variance") {
    const f = forecastFor(ctx, c.metric, obs.period);
    if (!f) return { result: "unknown", evidence: [{ ...ev, note: "No forecast available for comparison" }] };
    const fv = f[c.against];
    let variance: number | null;
    if (c.mode === "bps") variance = (obs.value - fv) * 10000;
    else if (c.mode === "pct") variance = fv === 0 ? null : ((obs.value - fv) / Math.abs(fv)) * 100;
    else variance = obs.value - fv;
    if (variance === null) return { result: "unknown", evidence: [{ ...ev, note: "Variance undefined (zero forecast)" }] };
    ev.expected = `${c.against} forecast ${fmt(fv, f.unit)}`;
    ev.note = `Variance ${variance.toFixed(c.mode === "abs" ? 4 : 1)}${c.mode === "bps" ? " bps" : c.mode === "pct" ? "%" : ""} (threshold ${OP_TEXT[c.op]} ${c.threshold})`;
    return { result: cmp(variance, c.op, c.threshold), evidence: [ev] };
  }
  // change vs prior period / prior year
  let prior: Observation | undefined;
  if (c.vs === "prior_period") prior = series[idx + 1];
  else {
    const target = Date.parse(obs.periodEnd) - 365 * 86400000;
    prior = series.find((s) => Math.abs(Date.parse(s.periodEnd) - target) < 20 * 86400000);
  }
  if (!prior) return { result: "unknown", evidence: [{ ...ev, note: `No ${c.vs.replace("_", " ")} observation` }] };
  let change: number | null;
  if (c.mode === "bps") change = (obs.value - prior.value) * 10000;
  else if (c.mode === "pct") change = prior.value === 0 ? null : ((obs.value - prior.value) / Math.abs(prior.value)) * 100;
  else change = obs.value - prior.value;
  if (change === null) return { result: "unknown", evidence: [{ ...ev, note: "Change undefined" }] };
  ev.expected = `${prior.period}: ${fmt(prior.value, prior.unit)}`;
  ev.note = `Change ${change.toFixed(1)}${c.mode === "bps" ? " bps" : c.mode === "pct" ? "%" : ""}`;
  return { result: cmp(change, c.op, c.threshold), evidence: [ev] };
}

export function evaluateCondition(c: Condition, ctx: RuleContext, offset = 0): EvalResult {
  switch (c.kind) {
    case "compare":
    case "variance":
    case "change": {
      const series = visibleSeries(ctx, c.metric);
      return evalOnObservation(c, ctx, series, offset);
    }
    case "consecutive": {
      const results: EvalResult[] = [];
      for (let i = 0; i < c.periods; i++) results.push(evaluateCondition(c.condition, ctx, offset + i));
      return { result: and3(results.map((r) => r.result)), evidence: results.flatMap((r) => r.evidence) };
    }
    case "and":
    case "or": {
      const results = c.conditions.map((x) => evaluateCondition(x, ctx, offset));
      const vals = results.map((r) => r.result);
      return { result: c.kind === "and" ? and3(vals) : or3(vals), evidence: results.flatMap((r) => r.evidence) };
    }
    case "date": {
      const date =
        c.field === "catalyst_due" ? (c.refId ? ctx.dates?.catalysts?.[c.refId] : undefined) : ctx.dates?.[c.field as "holding_period_end" | "review_date"];
      const desc = describe(c);
      if (!date) return { result: "unknown", evidence: [{ condition: desc, note: "Date not set" }] };
      const remaining = days(ctx.asOf, date);
      const result = c.op === "passed" ? remaining < 0 : remaining >= 0 && remaining <= (c.days ?? 30);
      return { result, evidence: [{ condition: desc, expected: date, actual: `${Math.round(remaining)} days remaining`, timestamp: ctx.asOf }] };
    }
    case "price_target": {
      const desc = describe(c);
      const p = ctx.price;
      if (!p) return { result: "unknown", evidence: [{ condition: desc, note: "No authorised market price available" }] };
      if (days(p.timestamp, ctx.asOf) > c.maxStalenessDays)
        return { result: "unknown", evidence: [{ condition: desc, actual: String(p.value), timestamp: p.timestamp, note: "Price data is stale" }] };
      const result = c.op === "gte" ? p.value >= p.target : p.value <= p.target;
      return { result, evidence: [{ condition: desc, expected: `Target ${p.target}`, actual: String(p.value), timestamp: p.timestamp }] };
    }
    case "event": {
      const desc = describe(c);
      const evts = (ctx.events ?? []).filter(
        (e) => e.type === c.eventType && e.date <= ctx.asOf && (!c.sinceDays || days(e.date, ctx.asOf) <= c.sinceDays),
      );
      // absence of a recorded event is "false" only because event capture is explicit; source coverage is disclosed in the UI
      if (!evts.length) return { result: false, evidence: [{ condition: desc, note: "No matching event recorded" }] };
      return { result: true, evidence: evts.map((e) => ({ condition: desc, actual: e.description, timestamp: e.date, source: e.source })) };
    }
  }
}

export interface RuleEvaluation {
  ruleId: string;
  result: Tri;
  evidence: Evidence[];
  asOf: string;
  /** Stable deduplication key: same rule + same latest data → same key */
  dedupeKey: string;
}

export function evaluateRule(rule: Rule, ctx: RuleContext): RuleEvaluation {
  const { result, evidence } = evaluateCondition(rule.condition, ctx);
  const periods = evidence.map((e) => e.period ?? e.expected ?? "").filter(Boolean);
  const dedupeKey = `${rule.id}|${result}|${[...new Set(periods)].sort().join(",")}`;
  return { ruleId: rule.id, result, evidence, asOf: ctx.asOf, dedupeKey };
}

export { describe as describeCondition };
