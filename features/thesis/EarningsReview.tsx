"use client";
import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { assumptionView } from "@/lib/monitoring/assumptions";
import { Badge, BasisBadge, Callout } from "@/components/ui";
import { fmtBps, fmtByUnit } from "@/lib/format";
import earnings from "@/fixtures/synthetic/earnings_events.json";
import type { Thesis } from "@/lib/store/types";

const qKey = (p: string) => {
  const m = /Q([1-4]) (\d{4})/.exec(p);
  return m ? `${m[2]}${m[1]}` : p;
};

export function EarningsReview({ thesis }: { thesis: Thesis }) {
  const ws = useWorkspace();
  const askClaude = useAnalystContext((s) => s.askClaude);
  const obs = ws.observations.filter((o) => o.company === thesis.ticker);
  const periods = useMemo(() => [...new Set(obs.filter((o) => /^Q/.test(o.period)).map((o) => o.period))].sort((a, b) => qKey(a).localeCompare(qKey(b))), [obs]);
  const [period, setPeriod] = useState(periods.at(-1) ?? "");
  if (!period) return <Callout>No quarterly results recorded yet.</Callout>;
  const [q, y] = period.split(" ");
  const prior = `${q} ${+y - 1}`;
  const prevQ = periods[periods.indexOf(period) - 1];
  const metrics = [...new Set(obs.filter((o) => o.period === period).map((o) => o.metric))];
  const get = (m: string, p?: string) => obs.find((o) => o.metric === m && o.period === p);
  const event = earnings.events.find((e) => e.company === thesis.ticker && e.period === period);
  const rows = metrics.map((m) => {
    const f = ws.forecasts.find((x) => x.thesisId === thesis.id && x.metric === m);
    const a = get(m, period)!;
    return { m, a, f, prior: get(m, prior), prev: get(m, prevQ), varBps: f ? (a.value - f.current) * 10000 : null };
  });
  const views = ws.forecasts.filter((f) => f.thesisId === thesis.id).map((f) => assumptionView(ws, f, thesis.ticker));
  const affected = views.filter((v) => v.latest?.period === period);
  const breached = affected.filter((v) => v.status === "breached" || v.status === "below");
  const caught = ws.alerts.filter((a) => a.ticker === thesis.ticker && (a.period === period || a.title.includes(period)));

  return (
    <div className="space-y-3 p-3">
      <div className="flex items-center gap-2">
        <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Reporting period">{periods.map((p) => <option key={p}>{p}</option>)}</select>
        <BasisBadge basis={obs.find((o) => o.period === period)?.basis ?? "reported"} />
        {event && <span className="text-xs text-muted">{event.title} · filed {event.filed}</span>}
        <button className="btn ml-auto" onClick={() => askClaude(`Compare ${thesis.ticker} ${period} results with the original and current forecasts, identify affected assumptions and guidance changes, say whether it supports or contradicts the thesis, and suggest forecast revisions for my approval.`)}><Sparkles size={12} /> Claude earnings reaction</button>
      </div>
      <table className="tbl">
        <thead>
          <tr><th>Metric</th><th className="text-right">Prior-year actual</th><th className="text-right">Previous quarter</th><th className="text-right">Original forecast</th><th className="text-right">Current forecast</th><th className="text-right">Actual</th><th className="text-right">Variance</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.m}>
              <td>{r.m}</td>
              <td className="td-num">{r.prior ? fmtByUnit(r.prior.value, r.prior.unit, 2) : "—"}</td>
              <td className="td-num">{r.prev ? fmtByUnit(r.prev.value, r.prev.unit, 2) : "—"}</td>
              <td className="td-num">{r.f ? fmtByUnit(r.f.original, r.f.unit, 2) : "—"}</td>
              <td className="td-num">{r.f ? fmtByUnit(r.f.current, r.f.unit, 2) : "—"}</td>
              <td className="td-num font-semibold">{fmtByUnit(r.a.value, r.a.unit, 2)}</td>
              <td className={`td-num ${r.varBps !== null && r.varBps < 0 ? "text-neg" : ""}`}>{fmtBps(r.varBps)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid md:grid-cols-2 gap-3 text-sm">
        <div className="border border-border rounded p-3 space-y-1">
          <div className="label">Preliminary earnings reaction (deterministic)</div>
          <div><span className="text-muted">What changed:</span> {rows.map((r) => `${r.m} ${fmtByUnit(r.a.value, r.a.unit, 2)}`).join("; ")}.</div>
          <div><span className="text-muted">Affected assumptions:</span> {affected.length ? affected.map((v) => `${v.forecast.label} (${fmtBps(v.varianceBps)})`).join("; ") : "none"}.</div>
          <div><span className="text-muted">Thesis read-across:</span> {breached.length ? <span className="text-warn">contradicts {breached.length} pillar assumption(s) — review required</span> : <span className="text-pos">consistent with approved forecasts</span>}.</div>
          {event?.guidance && <div><span className="text-muted">Guidance:</span> <span className="text-warn">{(event.guidance as any).note}</span></div>}
          <div><span className="text-muted">Valuation review:</span> {breached.length ? "yes — re-run the linked model scenario with revised forecasts" : "not triggered"}.</div>
        </div>
        <div className="border border-border rounded p-3 space-y-1">
          <div className="label">Alerts generated for {period}</div>
          {caught.length ? caught.map((a) => <div key={a.id} className="text-xs"><Badge tone={a.severity === "high" ? "neg" : "warn"}>{a.severity}</Badge> {a.title}</div>) : <div className="text-xs text-muted">None (run Sync to evaluate rules).</div>}
        </div>
      </div>
    </div>
  );
}
