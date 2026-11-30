"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { describeCondition, evaluateRule, RuleSchema, type Condition, type Observation, type Rule } from "@/lib/rule-engine";
import { Badge, Callout, Field, Panel, toast } from "@/components/ui";
import { uid, today } from "@/lib/format";
import type { Forecast } from "@/lib/store/types";

const KINDS: { id: Condition["kind"]; label: string }[] = [
  { id: "variance", label: "Variance vs forecast" },
  { id: "compare", label: "Compare to value / forecast" },
  { id: "change", label: "Period-over-period change" },
  { id: "consecutive", label: "Consecutive periods" },
  { id: "date", label: "Date condition" },
  { id: "price_target", label: "Price target (fresh data)" },
  { id: "event", label: "Event identified" },
  { id: "and", label: "ALL of (AND)" },
  { id: "or", label: "ANY of (OR)" },
];

function defaultCondition(kind: Condition["kind"], metric: string): Condition {
  switch (kind) {
    case "variance":
      return { kind, metric, against: "current", mode: "bps", op: "lt", threshold: -300 };
    case "compare":
      return { kind, metric, op: "gt", target: { kind: "const", value: 0.2 } };
    case "change":
      return { kind, metric, vs: "prior_period", mode: "bps", op: "lt", threshold: -100 };
    case "consecutive":
      return { kind, periods: 2, condition: { kind: "compare", metric, op: "gt", target: { kind: "const", value: 0.2 } } };
    case "date":
      return { kind, field: "holding_period_end", op: "within_days", days: 30 };
    case "price_target":
      return { kind, op: "gte", maxStalenessDays: 3 };
    case "event":
      return { kind, eventType: "regulatory" };
    case "and":
    case "or":
      return { kind, conditions: [defaultCondition("variance", metric), defaultCondition("compare", metric)] };
  }
}

const OPS = [
  { id: "lt", label: "<" },
  { id: "lte", label: "≤" },
  { id: "gt", label: ">" },
  { id: "gte", label: "≥" },
  { id: "eq", label: "=" },
] as const;

export function ConditionEditor({ value, onChange, metrics, depth = 0 }: { value: Condition; onChange: (c: Condition) => void; metrics: string[]; depth?: number }) {
  const metricSel = (m: string, set: (m: string) => void) => (
    <select className="input h-6" value={m} onChange={(e) => set(e.target.value)} aria-label="Metric">
      {[...new Set([m, ...metrics])].map((x) => <option key={x} value={x}>{x}</option>)}
    </select>
  );
  const opSel = (op: string, set: (o: any) => void) => (
    <select className="input h-6 w-14" value={op} onChange={(e) => set(e.target.value)} aria-label="Operator">
      {OPS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );
  const num = (v: number, set: (n: number) => void, w = "w-20") => <input className={`input h-6 ${w} font-mono`} type="number" step="any" value={v} onChange={(e) => set(+e.target.value)} aria-label="Value" />;
  return (
    <div className="border border-border rounded p-2 space-y-1.5" style={{ marginLeft: depth * 8 }}>
      <select className="input h-6" value={value.kind} onChange={(e) => onChange(defaultCondition(e.target.value as Condition["kind"], metrics[0] ?? "revenue_growth_yoy"))} aria-label="Condition type">
        {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
      </select>
      <div className="flex items-center gap-1.5 flex-wrap text-xs">
        {value.kind === "variance" && (
          <>
            IF {metricSel(value.metric, (m) => onChange({ ...value, metric: m }))} vs
            <select className="input h-6" value={value.against} onChange={(e) => onChange({ ...value, against: e.target.value as "original" | "current" })}><option value="current">approved current forecast</option><option value="original">original forecast</option></select>
            variance {opSel(value.op, (op) => onChange({ ...value, op }))} {num(value.threshold, (n) => onChange({ ...value, threshold: n }))}
            <select className="input h-6" value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as "bps" | "pct" | "abs" })}><option value="bps">bps</option><option value="pct">%</option><option value="abs">absolute</option></select>
            stale after {num(value.maxAgeDays ?? 140, (n) => onChange({ ...value, maxAgeDays: n }), "w-16")} days
          </>
        )}
        {value.kind === "compare" && (
          <>
            IF {metricSel(value.metric, (m) => onChange({ ...value, metric: m }))} {opSel(value.op, (op) => onChange({ ...value, op }))}
            <select className="input h-6" value={value.target.kind === "const" ? "const" : value.target.which} onChange={(e) => onChange({ ...value, target: e.target.value === "const" ? { kind: "const", value: 0 } : { kind: "forecast", which: e.target.value as "original" | "current" | "minimum" } })}>
              <option value="const">value</option>
              <option value="current">current forecast</option>
              <option value="original">original forecast</option>
              <option value="minimum">minimum forecast</option>
            </select>
            {value.target.kind === "const" && num(value.target.value, (n) => onChange({ ...value, target: { kind: "const", value: n } }))}
          </>
        )}
        {value.kind === "change" && (
          <>
            IF {metricSel(value.metric, (m) => onChange({ ...value, metric: m }))} change vs
            <select className="input h-6" value={value.vs} onChange={(e) => onChange({ ...value, vs: e.target.value as "prior_period" | "prior_year" })}><option value="prior_period">prior period</option><option value="prior_year">prior year</option></select>
            {opSel(value.op, (op) => onChange({ ...value, op }))} {num(value.threshold, (n) => onChange({ ...value, threshold: n }))}
            <select className="input h-6" value={value.mode} onChange={(e) => onChange({ ...value, mode: e.target.value as "bps" | "pct" | "abs" })}><option value="bps">bps</option><option value="pct">%</option><option value="abs">absolute</option></select>
          </>
        )}
        {value.kind === "consecutive" && (
          <div className="w-full space-y-1">
            <div>for {num(value.periods, (n) => onChange({ ...value, periods: Math.max(2, Math.round(n)) }), "w-14")} consecutive reporting periods:</div>
            <ConditionEditor value={value.condition} onChange={(c) => onChange({ ...value, condition: c })} metrics={metrics} depth={depth + 1} />
          </div>
        )}
        {value.kind === "date" && (
          <>
            IF
            <select className="input h-6" value={value.field} onChange={(e) => onChange({ ...value, field: e.target.value as any })}><option value="holding_period_end">holding period review date</option><option value="review_date">review date</option><option value="catalyst_due">catalyst deadline</option></select>
            <select className="input h-6" value={value.op} onChange={(e) => onChange({ ...value, op: e.target.value as any })}><option value="within_days">is within</option><option value="passed">has passed</option></select>
            {value.op === "within_days" && <>{num(value.days ?? 30, (n) => onChange({ ...value, days: n }), "w-14")} days</>}
            {value.field === "catalyst_due" && <input className="input h-6 w-28" placeholder="catalyst id" value={value.refId ?? ""} onChange={(e) => onChange({ ...value, refId: e.target.value })} />}
          </>
        )}
        {value.kind === "price_target" && (
          <>
            IF price
            <select className="input h-6" value={value.op} onChange={(e) => onChange({ ...value, op: e.target.value as "gte" | "lte" })}><option value="gte">≥</option><option value="lte">≤</option></select>
            approved price target, using market data no older than {num(value.maxStalenessDays, (n) => onChange({ ...value, maxStalenessDays: n }), "w-14")} days
          </>
        )}
        {value.kind === "event" && (
          <>
            IF an event of type <input className="input h-6 w-32" value={value.eventType} onChange={(e) => onChange({ ...value, eventType: e.target.value })} /> is recorded
          </>
        )}
        {(value.kind === "and" || value.kind === "or") && (
          <div className="w-full space-y-1">
            {value.conditions.map((c, i) => (
              <div key={i} className="flex gap-1 items-start">
                <div className="flex-1">
                  <ConditionEditor value={c} onChange={(nc) => onChange({ ...value, conditions: value.conditions.map((x, j) => (j === i ? nc : x)) })} metrics={metrics} depth={depth + 1} />
                </div>
                <button className="btn-ghost h-6" disabled={value.conditions.length <= 1} onClick={() => onChange({ ...value, conditions: value.conditions.filter((_, j) => j !== i) })} aria-label="Remove condition"><Trash2 size={11} /></button>
              </div>
            ))}
            <button className="btn-ghost h-6" onClick={() => onChange({ ...value, conditions: [...value.conditions, defaultCondition("compare", metrics[0] ?? "revenue")] })}><Plus size={11} /> add condition</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function RuleBuilder({ companyId, thesisId, forecasts, metrics, onSave, initial }: { companyId: string; thesisId?: string; forecasts: Forecast[]; metrics: string[]; onSave: (r: Rule) => void; initial?: Rule }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [cond, setCond] = useState<Condition>(initial?.condition ?? defaultCondition("variance", metrics[0] ?? "revenue_growth_yoy"));
  const [action, setAction] = useState<Rule["action"]>(initial?.action ?? "thesis_review");
  const [severity, setSeverity] = useState<Rule["severity"]>(initial?.severity ?? "medium");
  const [assumptionId, setAssumptionId] = useState(initial?.assumptionId ?? "");
  const [tests, setTests] = useState<{ metric: string; period: string; periodEnd: string; value: string; filed: string }[]>([
    { metric: metrics[0] ?? "", period: "Q2 2026", periodEnd: "2026-06-30", value: "", filed: "2026-08-05" },
    { metric: metrics[0] ?? "", period: "Q3 2026", periodEnd: "2026-09-30", value: "", filed: "2026-11-04" },
  ]);
  const [testAsOf, setTestAsOf] = useState(today());
  const [result, setResult] = useState<ReturnType<typeof evaluateRule> | null>(null);

  const build = (): Rule | null => {
    const r = RuleSchema.safeParse({ id: initial?.id ?? uid("rule"), name: name || describeCondition(cond), companyId, thesisId, assumptionId: assumptionId || undefined, condition: cond, action, severity, enabled: true });
    if (!r.success) {
      toast(`Invalid rule: ${r.error.issues[0]?.message}`, "neg");
      return null;
    }
    return r.data;
  };
  const runTest = () => {
    const r = build();
    if (!r) return;
    const obs: Observation[] = tests.filter((t) => t.value !== "" && Number.isFinite(+t.value)).map((t) => ({ metric: t.metric, period: t.period, periodEnd: t.periodEnd, value: +t.value, unit: "%", source: "simulated test observation", filed: t.filed }));
    setResult(evaluateRule(r, { asOf: testAsOf, observations: obs, forecasts: forecasts.map((f) => ({ metric: f.metric, original: f.original, current: f.current, minimum: f.minimum, unit: f.unit })), dates: { holding_period_end: "2026-12-01", review_date: "2026-12-01" }, price: null }));
  };

  return (
    <div className="space-y-3">
      <div className="grid md:grid-cols-4 gap-2">
        <Field label="Rule name"><input className="input" value={name} placeholder={describeCondition(cond)} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Linked assumption">
          <select className="input" value={assumptionId} onChange={(e) => setAssumptionId(e.target.value)}>
            <option value="">—</option>
            {forecasts.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
        <Field label="Action">
          <select className="input" value={action} onChange={(e) => setAction(e.target.value as Rule["action"])}>
            {["thesis_review", "model_review", "mark_achieved", "verify_catalyst", "investment_review", "exit_review", "valuation_review"].map((a) => <option key={a} value={a}>{a.replace(/_/g, " ")}</option>)}
          </select>
        </Field>
        <Field label="Severity">
          <select className="input" value={severity} onChange={(e) => setSeverity(e.target.value as Rule["severity"])}>
            {["info", "low", "medium", "high"].map((a) => <option key={a}>{a}</option>)}
          </select>
        </Field>
      </div>
      <ConditionEditor value={cond} onChange={setCond} metrics={metrics} />
      <div className="text-xs text-muted">Reads as: <span className="font-mono text-fg">{describeCondition(cond)}</span></div>
      <Panel title="Rule tester (simulated observations)">
        <div className="p-2 space-y-1.5">
          {tests.map((t, i) => (
            <div key={i} className="flex gap-1 items-center">
              <select className="input h-6" value={t.metric} onChange={(e) => setTests((x) => x.map((y, j) => (j === i ? { ...y, metric: e.target.value } : y)))}>{metrics.map((m) => <option key={m}>{m}</option>)}</select>
              <input className="input h-6 w-20" value={t.period} onChange={(e) => setTests((x) => x.map((y, j) => (j === i ? { ...y, period: e.target.value } : y)))} aria-label="Period" />
              <input className="input h-6 w-28" type="date" value={t.periodEnd} onChange={(e) => setTests((x) => x.map((y, j) => (j === i ? { ...y, periodEnd: e.target.value } : y)))} aria-label="Period end" />
              <input className="input h-6 w-20 font-mono" placeholder="value" value={t.value} onChange={(e) => setTests((x) => x.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} aria-label="Value (decimal)" />
              <span className="text-2xs text-subtle">filed</span>
              <input className="input h-6 w-28" type="date" value={t.filed} onChange={(e) => setTests((x) => x.map((y, j) => (j === i ? { ...y, filed: e.target.value } : y)))} aria-label="Filed" />
              <button className="btn-ghost h-6" onClick={() => setTests((x) => x.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 size={11} /></button>
            </div>
          ))}
          <div className="flex gap-1 items-center">
            <button className="btn-ghost h-6" onClick={() => setTests((x) => [...x, { metric: metrics[0] ?? "", period: "", periodEnd: today(), value: "", filed: today() }])}><Plus size={11} /> observation</button>
            <span className="text-2xs text-subtle ml-2">evaluate as of</span>
            <input className="input h-6 w-32" type="date" value={testAsOf} onChange={(e) => setTestAsOf(e.target.value)} />
            <button className="btn ml-auto" onClick={runTest}>Test rule</button>
          </div>
          {result && (
            <div className="border border-border rounded p-2 text-xs space-y-1">
              <div>Result: {result.result === true ? <Badge tone="neg">TRUE — would alert</Badge> : result.result === false ? <Badge tone="muted">FALSE</Badge> : <Badge tone="warn">UNKNOWN — missing/stale data</Badge>}</div>
              {result.evidence.map((e, i) => (
                <div key={i} className="text-muted">{[e.condition, e.actual && `actual ${e.actual}`, e.expected && `expected ${e.expected}`, e.period, e.note].filter(Boolean).join(" · ")}</div>
              ))}
            </div>
          )}
          <div className="text-2xs text-subtle">Values are decimals (3% = 0.03). Missing or stale observations make the rule UNKNOWN, never false.</div>
        </div>
      </Panel>
      <div className="flex justify-end gap-1">
        <button className="btn-primary" onClick={() => { const r = build(); if (r) onSave(r); }}>Save rule</button>
      </div>
      <Callout>Rules are validated structured data (no code is evaluated). Each triggered rule records its condition, expected and actual values, period, source, timestamp, assumption and thesis.</Callout>
    </div>
  );
}
