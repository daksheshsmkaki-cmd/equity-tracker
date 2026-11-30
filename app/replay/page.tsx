"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, RotateCcw } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeader } from "@/components/shell/AppShell";
import { Badge, BasisBadge, Callout, cx, Panel, severityTone, toast } from "@/components/ui";
import { runReplay, type ReplayManifest, type ReplayObservation } from "@/lib/replay";
import { useAnalystContext } from "@/lib/store/context";
import { fmtBps, fmtDate, fmtMm, fmtPct, fmtUsd } from "@/lib/format";
import manifestJson from "@/fixtures/historical/replay_manifest.json";
import obsJson from "@/fixtures/historical/financial_observations.json";
import sources from "@/fixtures/historical/sources.json";

const manifest = manifestJson as unknown as ReplayManifest;
const observations = (obsJson as { observations: ReplayObservation[] }).observations;
const unavailable = (obsJson as any).unavailable as { metric: string; label: string; reason: string; diligence: string }[];

const STATUS_TONE: Record<string, "pos" | "neg" | "warn" | "muted" | "chart"> = { awaiting_data: "muted", on_track: "pos", ahead: "pos", below: "warn", breached: "neg", achieved: "pos" };
const STAGE_TONE: Record<string, "pos" | "neg" | "warn" | "muted" | "chart"> = { pending: "muted", in_progress: "chart", event_occurred: "chart", impact_observed: "pos", requires_verification: "warn", delayed: "neg", expired: "muted", market_recognition_review: "warn" };

export default function ReplayPage() {
  const [step, setStep] = useState(0);
  const [approved, setApproved] = useState<Record<string, number>>({});
  const setCtx = useAnalystContext((s) => s.setCtx);
  useEffect(() => setCtx({ page: "replay", ticker: "HCA", workbookId: undefined, workbookName: undefined, extra: { replayStep: manifest.steps[step].id, asOf: manifest.steps[step].asOf } }), [step, setCtx]);
  const state = useMemo(() => runReplay(manifest, observations, step, approved), [step, approved]);
  const pendingRevision = manifest.suggestedRevisions.find((r) => manifest.steps.findIndex((s) => s.id === r.afterStep) <= step && approved[`${r.afterStep}:${r.forecastId}`] === undefined);
  const quarters = state.visible.filter((o) => /^Q/.test(o.period));
  const chartMetric = (m: string) =>
    ["Q1 2023", "Q2 2023", "Q3 2023", "Q4 2023", "Q1 2024", "Q2 2024", "Q3 2024", "Q4 2024"].map((p) => ({ period: p.replace(" 20", "'"), value: quarters.find((o) => o.metric === m && o.period === p)?.value ?? null }));
  const step0 = runReplay(manifest, observations, 0);

  return (
    <div className="pb-6">
      <PageHeader
        title="Historical investment replay — HCA Healthcare (2024)"
        badges={<><BasisBadge basis="sec" /><BasisBadge basis="illustrative" /></>}
        sub="Reported figures are SEC XBRL facts as originally filed. Thesis, forecasts, rules, catalysts and valuation multiple are illustrative analyst inputs. Only information filed on or before each step's date is visible."
        actions={
          <button className="btn" onClick={() => { setStep(0); setApproved({}); toast("Replay reset", "pos"); }}>
            <RotateCcw size={12} /> Reset replay
          </button>
        }
      />
      <div className="px-4 space-y-3">
        {/* stepper */}
        <div className="panel p-2 grid grid-cols-[auto_repeat(6,minmax(0,1fr))_auto] items-center gap-1.5">
          <button className="btn" disabled={step === 0} onClick={() => setStep((s) => s - 1)} aria-label="Previous step"><ChevronLeft size={13} /></button>
          {manifest.steps.map((s, i) => (
            <button key={s.id} onClick={() => setStep(i)} className={cx("min-w-0 text-left rounded border px-2 py-1.5", i === step ? "border-accent bg-accent/10" : i < step ? "border-border bg-elevated" : "border-border text-muted")}>
              <div className="font-mono text-2xs text-subtle">{fmtDate(s.asOf)}</div>
              <div className="text-sm truncate">{s.title}</div>
            </button>
          ))}
          <button className="btn-primary" disabled={step === manifest.steps.length - 1} onClick={() => setStep((s) => s + 1)} aria-label="Next step">Advance <ChevronRight size={13} /></button>
        </div>

        <Callout title={`As of ${fmtDate(state.step.asOf)} — ${state.step.title}`}>
          {state.step.description} {state.newlyVisible.length > 0 && step > 0 && `${state.newlyVisible.length} new verified observations became available.`}
          {state.step.eventId && (() => {
            const f = sources.filings.find((x) => x.id === state.step.eventId);
            return f ? <a className="ml-2 text-chart inline-flex items-center gap-1" href={f.indexUrl} target="_blank" rel="noreferrer noopener">{f.form} accession {f.accessionNumber} <ExternalLink size={11} /></a> : null;
          })()}
        </Callout>

        <div className="grid xl:grid-cols-3 gap-3">
          <Panel title="Thesis (approved baseline · immutable)" className="xl:col-span-1">
            <div className="p-3 space-y-2 text-sm">
              <div className="font-medium">{manifest.thesis.title}</div>
              <p className="text-muted text-xs">{manifest.thesis.summary}</p>
              <div className="text-xs"><span className="label">Variant perception</span><div className="text-muted">{manifest.thesis.variantPerception}</div></div>
              <div className="text-xs"><span className="label">Invalidation</span><div className="text-muted">{manifest.thesis.invalidation}</div></div>
              <div className="label pt-1">Pillars</div>
              {manifest.thesis.pillars.map((p) => (
                <div key={p.id} className="border border-border rounded px-2 py-1">
                  <div className="text-sm">{p.claim}</div>
                  <div className="text-2xs text-subtle">Evidence: {p.requiredEvidence}</div>
                </div>
              ))}
              <div className="text-2xs text-subtle">Research date {fmtDate(manifest.researchDate)} · illustrative entry {fmtDate(manifest.position.entryDate)} · {manifest.position.entryPriceNote}</div>
            </div>
          </Panel>

          <Panel title="Assumption monitor" className="xl:col-span-2">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="text-right">Original fcst</th>
                  <th className="text-right">Current fcst</th>
                  <th className="text-right">Latest actual</th>
                  <th>Period / filed</th>
                  <th className="text-right">Variance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {state.assumptions.map((a) => (
                  <tr key={a.forecast.id}>
                    <td>{a.forecast.label}<div className="text-2xs text-subtle">{a.forecast.tolerance}</div></td>
                    <td className="td-num">{fmtPct(a.forecast.original, 2)}</td>
                    <td className={cx("td-num", a.forecast.current !== a.forecast.original && "text-accent")}>{fmtPct(a.forecast.current, 2)}</td>
                    <td className="td-num">{a.latest ? fmtPct(a.latest.value, 2) : "—"}</td>
                    <td className="text-xs text-muted">{a.latest ? <a className="hover:text-chart" href={a.latest.source} target="_blank" rel="noreferrer noopener" title={a.latest.derivation ?? a.latest.sourceLabel}>{a.latest.period} · {fmtDate(a.latest.filed)}</a> : "awaiting data"}</td>
                    <td className="td-num">{fmtBps(a.varianceBps)}</td>
                    <td><Badge tone={STATUS_TONE[a.status] ?? "muted"}>{a.status.replace("_", " ")}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Ratios are application-derived from verbatim SEC values (formula shown on hover). Derived EBITDA = pretax income + interest + D&A — not HCA&apos;s adjusted EBITDA.</div>
            {pendingRevision && (
              <div className="m-3 border border-accent/40 bg-accent/5 rounded p-2 text-sm space-y-1">
                <div className="flex items-center gap-2"><Badge tone="accent">Suggested model revision</Badge><span className="text-2xs text-subtle">requires analyst approval · original forecast preserved</span></div>
                <div>{manifest.forecasts.find((f) => f.id === pendingRevision.forecastId)?.label}: {fmtPct(pendingRevision.from, 2)} → <span className="text-accent">{fmtPct(pendingRevision.to, 2)}</span></div>
                <div className="text-xs text-muted">{pendingRevision.reasoning}</div>
                <div className="flex gap-1">
                  <button className="btn-primary" onClick={() => { setApproved((a) => ({ ...a, [`${pendingRevision.afterStep}:${pendingRevision.forecastId}`]: pendingRevision.to })); toast("Revision approved; applies from the next step", "pos"); }}>Approve</button>
                  <button className="btn" onClick={() => setApproved((a) => ({ ...a, [`${pendingRevision.afterStep}:${pendingRevision.forecastId}`]: pendingRevision.from }))}>Reject</button>
                </div>
              </div>
            )}
          </Panel>
        </div>

        <div className="grid xl:grid-cols-3 gap-3">
          <Panel title={`Rule evaluation (${state.evaluations.length} rules)`} className="xl:col-span-2">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Result</th>
                  <th>Actual</th>
                  <th>Expected / note</th>
                  <th>Period</th>
                </tr>
              </thead>
              <tbody>
                {state.evaluations.map((e) => {
                  const ev = e.evidence[0] ?? {};
                  return (
                    <tr key={e.rule.id}>
                      <td className="max-w-[260px] truncate" title={e.rule.name}>{e.rule.name}</td>
                      <td>{e.result === true ? <Badge tone={e.rule.action === "mark_achieved" ? "pos" : "neg"}>TRUE</Badge> : e.result === false ? <Badge tone="muted">false</Badge> : <Badge tone="warn">UNKNOWN</Badge>}</td>
                      <td className="font-mono text-xs">{ev.actual ?? "—"}</td>
                      <td className="text-xs text-muted max-w-[280px] truncate" title={[ev.expected, ev.note].filter(Boolean).join(" · ")}>{[ev.expected, ev.note].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="text-xs">{ev.period ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Three-valued logic: missing or stale data evaluates to UNKNOWN, never to false or zero. Price rules stay UNKNOWN without authorised price data.</div>
          </Panel>
          <Panel title={`Alerts (${state.allAlerts.length} total, ${state.newAlerts.length} new at this step)`}>
            <div className="divide-y divide-border max-h-80 overflow-auto">
              {[...state.allAlerts].reverse().map((a) => (
                <div key={a.id} className={cx("px-3 py-2", state.newAlerts.includes(a) && "bg-accent/5")}>
                  <div className="flex items-center gap-2">
                    <Badge tone={severityTone(a.severity)}>{a.severity}</Badge>
                    <span className="text-sm truncate">{a.ruleName}</span>
                    {state.newAlerts.includes(a) && <Badge tone="accent">new</Badge>}
                  </div>
                  <div className="text-xs text-muted mt-0.5">{a.evidence.map((e) => [e.actual && `Actual ${e.actual}`, e.expected && `expected ${e.expected}`, e.note].filter(Boolean).join(" · ")).join(" | ")}</div>
                  <div className="text-2xs text-subtle">{fmtDate(a.asOf)} · action: {a.action.replace(/_/g, " ")}</div>
                </div>
              ))}
              {!state.allAlerts.length && <div className="p-4 text-sm text-muted">No rule has triggered yet.</div>}
            </div>
          </Panel>
        </div>

        <div className="grid xl:grid-cols-3 gap-3">
          {[
            { m: "revenue_growth_yoy", label: "Revenue growth YoY", f: manifest.forecasts[0] },
            { m: "ebitda_margin_derived", label: "Derived EBITDA margin", f: manifest.forecasts[2] },
            { m: "labor_pct_revenue", label: "Salaries & benefits % revenue", f: manifest.forecasts[1] },
          ].map((c) => (
            <Panel key={c.m} title={`${c.label} (quarterly, verified)`}>
              <div className="h-44 p-2">
                <ResponsiveContainer>
                  <LineChart data={chartMetric(c.m)}>
                    <CartesianGrid stroke="rgb(var(--border))" strokeDasharray="2 4" vertical={false} />
                    <XAxis dataKey="period" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" />
                    <YAxis tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" width={44} domain={["auto", "auto"]} tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} />
                    <Tooltip contentStyle={{ background: "rgb(var(--elevated))", border: "1px solid rgb(var(--border))", fontSize: 11 }} formatter={(v: any) => (typeof v === "number" ? fmtPct(v, 2) : "not yet filed")} />
                    <ReferenceLine y={state.forecasts.find((f) => f.id === c.f.id)!.current} stroke="rgb(var(--accent))" strokeDasharray="4 3" label={{ value: "approved fcst", fill: "rgb(var(--accent))", fontSize: 9, position: "insideTopRight" }} />
                    <Line dataKey="value" stroke="rgb(var(--chart))" dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
          ))}
        </div>

        <div className="grid xl:grid-cols-3 gap-3">
          <Panel title="Catalysts (three distinct stages)">
            <div className="divide-y divide-border">
              {state.catalysts.map((c) => (
                <div key={c.catalyst.id} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-sm"><span className="truncate">{c.catalyst.name}</span><Badge tone={STAGE_TONE[c.stage] ?? "muted"}>{c.stage.replace(/_/g, " ")}</Badge></div>
                  <div className="text-2xs text-subtle">{fmtDate(c.catalyst.expectedStart)} – {fmtDate(c.catalyst.expectedEnd)} · {c.catalyst.type.replace("_", " ")}</div>
                  <div className="text-xs text-muted mt-0.5">{c.note}</div>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Holding period">
            <div className="p-3 space-y-2">
              <div className="flex justify-between text-sm"><span className="text-muted">Entry (illustrative)</span><span className="font-mono">{fmtDate(manifest.position.entryDate)}</span></div>
              <div className="flex justify-between text-sm"><span className="text-muted">Original review date</span><span className="font-mono">{fmtDate(state.holding.reviewDate)}</span></div>
              <div className="h-2 bg-elevated rounded overflow-hidden"><div className={cx("h-full", state.holding.daysRemaining <= 30 ? "bg-warn" : "bg-chart")} style={{ width: `${Math.min(100, (state.holding.elapsedDays / state.holding.horizonDays) * 100)}%` }} /></div>
              <div className={cx("text-sm", state.holding.daysRemaining < 0 ? "text-neg" : state.holding.daysRemaining <= 30 ? "text-warn" : "text-muted")}>
                {state.holding.daysRemaining >= 0 ? `${state.holding.daysRemaining} days remaining` : `Expired ${-state.holding.daysRemaining} days ago — exit review required`}
              </div>
              <div className="text-2xs text-subtle">Equity Tracker never executes trades or recommends selling; it requests a documented review.</div>
            </div>
          </Panel>
          <Panel title="Illustrative valuation">
            <div className="p-3 space-y-1 text-sm">
              <div className="flex justify-between"><span className="text-muted">FY2024E revenue</span><span className="font-mono">${fmtMm(state.valuation.revenueForecast, 0)}mm</span></div>
              <div className="flex justify-between"><span className="text-muted">FY2024E derived EBITDA</span><span className="font-mono">${fmtMm(state.valuation.ebitdaForecast, 0)}mm</span></div>
              <div className="flex justify-between"><span className="text-muted">EV @ {manifest.valuation.multiple.toFixed(1)}x</span><span className="font-mono">${fmtMm(state.valuation.enterpriseValue, 0)}mm</span></div>
              <div className="flex justify-between"><span className="text-muted">Net debt (latest known)</span><span className="font-mono">${fmtMm(state.valuation.netDebt, 0)}mm</span></div>
              <div className="flex justify-between font-semibold"><span>Illustrative value / share</span><span className="font-mono">{fmtUsd(state.valuation.perShare)}</span></div>
              <div className="flex justify-between text-xs"><span className="text-muted">At research date</span><span className="font-mono">{fmtUsd(step0.valuation.perShare)}</span></div>
              <div className="text-2xs text-subtle pt-1">{manifest.valuation.note}</div>
            </div>
          </Panel>
        </div>

        <Panel title="Unavailable operating KPIs">
          <div className="p-3 text-sm space-y-1">
            {unavailable.map((u) => (
              <div key={u.metric}>
                <span className="font-medium">{u.label}</span> — <span className="text-muted">{u.reason}</span>
                <div className="text-xs text-warn">Diligence question: {u.diligence}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title={`Revision history & evidence (${state.visible.length} observations visible)`}>
          <div className="max-h-72 overflow-auto">
            <table className="tbl">
              <thead>
                <tr><th>Metric</th><th>Period</th><th className="text-right">Value</th><th>Basis</th><th>Filed</th><th>Source</th></tr>
              </thead>
              <tbody>
                {[...state.visible].filter((o) => /revenue$|labor_pct|ebitda_margin|eps_diluted|revenue_growth/.test(o.metric)).sort((a, b) => b.filed.localeCompare(a.filed)).map((o, i) => (
                  <tr key={i} className={cx(state.newlyVisible.includes(o) && step > 0 && "[&>td]:bg-accent/5")}>
                    <td>{o.metric}</td>
                    <td>{o.period}</td>
                    <td className="td-num">{o.unit === "%" ? fmtPct(o.value, 2) : o.unit === "USD/share" ? fmtUsd(o.value) : `$${fmtMm(o.value, 0)}mm`}</td>
                    <td><BasisBadge basis={o.basis} /></td>
                    <td className="text-xs">{fmtDate(o.filed)}</td>
                    <td className="text-xs max-w-[360px] truncate"><a className="text-chart hover:underline" href={o.source} target="_blank" rel="noreferrer noopener" title={o.derivation ?? o.sourceLabel}>{o.derivation ? "derived · " : ""}{o.sourceLabel}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Approved revisions: {Object.entries(approved).map(([k, v]) => `${k} → ${fmtPct(v, 2)}`).join(", ") || "none"}. The baseline thesis and original forecasts are never rewritten. <Link className="text-chart" href="/company?t=HCA">Open HCA in the research terminal</Link></div>
        </Panel>
      </div>
    </div>
  );
}
