import { describe, expect, it } from "vitest";
import { and3, evaluateRule, or3, RuleSchema, type Observation, type Rule, type RuleContext } from "@/lib/rule-engine";
import { runReplay, type ReplayManifest, type ReplayObservation } from "@/lib/replay";
import manifest from "@/fixtures/historical/replay_manifest.json";
import hist from "@/fixtures/historical/financial_observations.json";

const obs = (metric: string, period: string, periodEnd: string, value: number, filed: string, unit = "%"): Observation => ({
  metric,
  period,
  periodEnd,
  value,
  unit,
  source: "test",
  filed,
});

const rule = (condition: Rule["condition"], extra: Partial<Rule> = {}): Rule =>
  RuleSchema.parse({ id: "r1", name: "test", companyId: "X", condition, action: "thesis_review", severity: "high", enabled: true, ...extra });

const ctx = (o: Observation[], extra: Partial<RuleContext> = {}): RuleContext => ({
  asOf: "2024-12-31",
  observations: o,
  forecasts: [{ metric: "growth", original: 0.08, current: 0.07, minimum: 0.05, unit: "%" }],
  ...extra,
});

describe("three-valued logic", () => {
  it("AND / OR truth tables with unknown", () => {
    expect(and3([true, "unknown"])).toBe("unknown");
    expect(and3([false, "unknown"])).toBe(false);
    expect(or3([true, "unknown"])).toBe(true);
    expect(or3([false, "unknown"])).toBe("unknown");
  });
});

describe("rule evaluation", () => {
  const growthRule = rule({ kind: "variance", metric: "growth", against: "current", mode: "bps", op: "lt", threshold: -300 });

  it("triggers on a basis-point threshold breach vs the approved forecast", () => {
    const r = evaluateRule(growthRule, ctx([obs("growth", "Q3", "2024-09-30", 0.035, "2024-10-30")]));
    expect(r.result).toBe(true);
    expect(r.evidence[0].note).toMatch(/-350\.0 bps/);
  });

  it("does not trigger inside tolerance", () => {
    expect(evaluateRule(growthRule, ctx([obs("growth", "Q3", "2024-09-30", 0.05, "2024-10-30")])).result).toBe(false);
  });

  it("returns unknown for missing data instead of treating it as zero", () => {
    expect(evaluateRule(growthRule, ctx([])).result).toBe("unknown");
  });

  it("returns unknown for stale observations", () => {
    const r = rule({ kind: "variance", metric: "growth", against: "current", mode: "bps", op: "lt", threshold: -300, maxAgeDays: 120 });
    expect(evaluateRule(r, ctx([obs("growth", "Q1", "2024-03-31", 0.01, "2024-04-30")])).result).toBe("unknown");
  });

  it("ignores information filed after the as-of date (no look-ahead)", () => {
    const o = [obs("growth", "Q3", "2024-09-30", 0.01, "2024-10-30")];
    expect(evaluateRule(growthRule, ctx(o, { asOf: "2024-10-29" })).result).toBe("unknown");
    expect(evaluateRule(growthRule, ctx(o, { asOf: "2024-10-30" })).result).toBe(true);
  });

  it("uses the latest restatement known as of the date", () => {
    const o = [obs("growth", "Q3", "2024-09-30", 0.01, "2024-10-30"), obs("growth", "Q3", "2024-09-30", 0.06, "2025-02-01")];
    expect(evaluateRule(growthRule, ctx(o, { asOf: "2024-12-31" })).result).toBe(true);
    expect(evaluateRule(growthRule, ctx(o, { asOf: "2025-03-01" })).result).toBe(false);
  });

  it("evaluates consecutive-period rules", () => {
    const r = rule({ kind: "consecutive", periods: 2, condition: { kind: "compare", metric: "m", op: "gt", target: { kind: "const", value: 0.2 } } });
    const two = [obs("m", "Q2", "2024-06-30", 0.21, "2024-07-30"), obs("m", "Q3", "2024-09-30", 0.22, "2024-10-30")];
    expect(evaluateRule(r, ctx(two)).result).toBe(true);
    expect(evaluateRule(r, ctx([two[1]])).result).toBe("unknown");
    expect(evaluateRule(r, ctx([obs("m", "Q2", "2024-06-30", 0.19, "2024-07-30"), two[1]])).result).toBe(false);
  });

  it("evaluates compound AND/OR rules", () => {
    const r = rule({
      kind: "or",
      conditions: [
        { kind: "compare", metric: "a", op: "gt", target: { kind: "const", value: 1 } },
        { kind: "compare", metric: "b", op: "gt", target: { kind: "const", value: 1 } },
      ],
    });
    expect(evaluateRule(r, ctx([obs("a", "Q3", "2024-09-30", 2, "2024-10-01", "x")])).result).toBe(true);
    expect(evaluateRule(r, ctx([obs("a", "Q3", "2024-09-30", 0, "2024-10-01", "x")])).result).toBe("unknown");
  });

  it("evaluates period-over-period change", () => {
    const r = rule({ kind: "change", metric: "m", vs: "prior_period", mode: "bps", op: "lt", threshold: -50 });
    const o = [obs("m", "Q2", "2024-06-30", 0.2, "2024-07-30"), obs("m", "Q3", "2024-09-30", 0.19, "2024-10-30")];
    expect(evaluateRule(r, ctx(o)).result).toBe(true);
  });

  it("evaluates date conditions for holding periods and catalysts", () => {
    const within = rule({ kind: "date", field: "holding_period_end", op: "within_days", days: 30 });
    const passed = rule({ kind: "date", field: "holding_period_end", op: "passed" });
    expect(evaluateRule(within, ctx([], { asOf: "2025-02-10", dates: { holding_period_end: "2025-03-01" } })).result).toBe(true);
    expect(evaluateRule(within, ctx([], { asOf: "2025-01-01", dates: { holding_period_end: "2025-03-01" } })).result).toBe(false);
    expect(evaluateRule(passed, ctx([], { asOf: "2025-03-02", dates: { holding_period_end: "2025-03-01" } })).result).toBe(true);
    const cat = rule({ kind: "date", field: "catalyst_due", op: "passed", refId: "c1" });
    expect(evaluateRule(cat, ctx([], { dates: { catalysts: { c1: "2024-06-30" } } })).result).toBe(true);
  });

  it("requires fresh market data for price-target rules", () => {
    const r = rule({ kind: "price_target", op: "gte", maxStalenessDays: 3 });
    expect(evaluateRule(r, ctx([], { price: null })).result).toBe("unknown");
    expect(evaluateRule(r, ctx([], { price: { value: 110, target: 100, timestamp: "2024-12-01" } })).result).toBe("unknown");
    expect(evaluateRule(r, ctx([], { price: { value: 110, target: 100, timestamp: "2024-12-30" } })).result).toBe(true);
  });

  it("rejects malformed or executable rule definitions", () => {
    expect(() => RuleSchema.parse({ id: "x", name: "x", companyId: "x", action: "thesis_review", severity: "high", enabled: true, condition: { kind: "eval", code: "process.exit()" } })).toThrow();
  });

  it("produces stable dedupe keys", () => {
    const o = [obs("growth", "Q3", "2024-09-30", 0.035, "2024-10-30")];
    expect(evaluateRule(growthRule, ctx(o)).dedupeKey).toBe(evaluateRule(growthRule, ctx(o, { asOf: "2024-12-30" })).dedupeKey);
  });
});

describe("HCA historical replay (verified SEC data, illustrative thesis)", () => {
  const m = manifest as unknown as ReplayManifest;
  const o = (hist as { observations: ReplayObservation[] }).observations;

  it("shows only information available at the research date", () => {
    const s = runReplay(m, o, 0);
    expect(s.visible.every((x) => x.filed <= "2024-03-01")).toBe(true);
    expect(s.visible.some((x) => x.period === "Q1 2024")).toBe(false);
    expect(s.visible.find((x) => x.metric === "revenue" && x.period === "FY2023")!.value).toBe(64968000000);
  });

  it("flags the Q3 2024 derived EBITDA margin breach and only once", () => {
    const s3 = runReplay(m, o, 3);
    const breach = s3.newAlerts.find((a) => a.ruleId === "r-margin-breach");
    expect(breach).toBeDefined();
    expect(breach!.evidence[0].period).toBe("Q3 2024");
    const s4 = runReplay(m, o, 4);
    expect(s4.newAlerts.find((a) => a.ruleId === "r-margin-breach")).toBeUndefined();
    expect(s4.allAlerts.filter((a) => a.ruleId === "r-margin-breach")).toHaveLength(1);
  });

  it("marks the labour pillar achieved and raises holding-period alerts", () => {
    expect(runReplay(m, o, 1).assumptions.find((r) => r.forecast.id === "f-labor")!.status).toBe("on_track");
    expect(runReplay(m, o, 2).assumptions.find((r) => r.forecast.id === "f-labor")!.status).toBe("achieved");
    const s4 = runReplay(m, o, 4);
    expect(s4.newAlerts.some((a) => a.ruleId === "r-holding-30d")).toBe(true);
    const s5 = runReplay(m, o, 5);
    expect(s5.newAlerts.some((a) => a.ruleId === "r-holding-expired")).toBe(true);
  });

  it("keeps price rules unknown without authorised price data", () => {
    const s = runReplay(m, o, 4);
    expect(s.evaluations.find((e) => e.rule.id === "r-price-target")!.result).toBe("unknown");
  });

  it("applies an approved forecast revision only after approval and keeps the original", () => {
    const without = runReplay(m, o, 4);
    const withRev = runReplay(m, o, 4, { "s3:f-margin": 0.196 });
    expect(without.forecasts.find((f) => f.id === "f-margin")!.current).toBe(0.2);
    const f = withRev.forecasts.find((x) => x.id === "f-margin")!;
    expect(f.current).toBe(0.196);
    expect(f.original).toBe(0.2);
    expect(withRev.valuation.perShare!).toBeLessThan(without.valuation.perShare!);
  });
});
