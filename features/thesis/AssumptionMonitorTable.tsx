"use client";
import Link from "next/link";
import { useState } from "react";
import { FlaskConical, Pencil, Plus } from "lucide-react";
import { Badge, Field, Modal, toast } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { assumptionView, STATUS_LABEL, STATUS_TONE } from "@/lib/monitoring/assumptions";
import { fmtBps, fmtByUnit, fmtDate, uid } from "@/lib/format";
import { openSession, simulate } from "@/lib/workbook-engine/session";
import type { Forecast, Thesis } from "@/lib/store/types";

export function AssumptionMonitorTable({ thesis }: { thesis: Thesis }) {
  const ws = useWorkspace();
  const forecasts = ws.forecasts.filter((f) => f.thesisId === thesis.id);
  const [revise, setRevise] = useState<Forecast | null>(null);
  const [val, setVal] = useState("");
  const [reason, setReason] = useState("");
  const [adding, setAdding] = useState(false);
  const [nf, setNf] = useState({ label: "", metric: "", value: "", unit: "%", cell: "" });

  const applyToModel = async (f: Forecast) => {
    if (!f.linkedCell) return toast("No linked workbook cell for this assumption", "neg");
    const wbId = f.workbookId ?? "wb-master";
    try {
      const s = await openSession(wbId);
      const outKeys = s.headline.map((h) => h.key);
      const out = simulate(s.engine, { [f.linkedCell]: f.current }, outKeys);
      ws.saveScenario({
        id: uid("sc"),
        workbookId: wbId,
        name: `${thesis.ticker}: ${f.label} → approved forecast`,
        kind: "custom",
        edits: { [f.linkedCell]: f.current },
        outputs: Object.fromEntries(outKeys.map((k) => [k, typeof out[k] === "number" ? (out[k] as number) : null])),
        calculatedAt: new Date().toISOString(),
        reasoning: `Applied approved forecast revision for ${f.label} (${fmtByUnit(f.original, f.unit, 2)} original → ${fmtByUnit(f.current, f.unit, 2)} current). Original model and thesis preserved.`,
        status: "draft",
        exports: [],
      });
      toast("Linked model scenario created (draft) — original workbook unchanged", "pos");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not open the linked workbook", "neg");
    }
  };

  return (
    <div>
      <div className="overflow-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Metric</th>
              <th className="text-right">Original forecast</th>
              <th className="text-right">Current forecast</th>
              <th className="text-right">Actual</th>
              <th className="text-right">Variance</th>
              <th>Status</th>
              <th>Model impact</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {forecasts.map((f) => {
              const v = assumptionView(ws, f, thesis.ticker);
              return (
                <tr key={f.id}>
                  <td>
                    {f.label}
                    <div className="text-2xs text-subtle">{f.metric} · {f.frequency}{v.ruleIds.length ? ` · ${v.ruleIds.length} rule(s)` : ""}</div>
                  </td>
                  <td className="td-num">{fmtByUnit(f.original, f.unit, 2)}</td>
                  <td className="td-num">
                    <span className={f.current !== f.original ? "text-accent" : ""}>{fmtByUnit(f.current, f.unit, 2)}</span>
                    {f.revisions.length > 0 && <div className="text-2xs text-subtle">{f.revisions.length} approved revision(s)</div>}
                  </td>
                  <td className="td-num" title={v.latest ? `${v.latest.source} · filed ${v.latest.filed} · ${v.latest.basis}` : undefined}>
                    {v.latest ? fmtByUnit(v.latest.value, v.latest.unit, 2) : "—"}
                    {v.latest && <div className="text-2xs text-subtle">{v.latest.period} · {fmtDate(v.latest.filed)}</div>}
                  </td>
                  <td className="td-num">{fmtBps(v.varianceBps)}</td>
                  <td><Badge tone={STATUS_TONE[v.status]}>{STATUS_LABEL[v.status]}</Badge>{v.latest?.basis === "synthetic" && <div className="text-2xs text-warn">synthetic</div>}</td>
                  <td className="text-xs">{f.linkedCell ? <Link className="font-mono text-chart hover:underline" href={`/lab/model?id=${f.workbookId ?? "wb-master"}&cell=${encodeURIComponent(f.linkedCell)}`}>{f.linkedCell}</Link> : <span className="text-subtle">not linked</span>}</td>
                  <td className="whitespace-nowrap">
                    <button className="btn-ghost h-6" onClick={() => { setRevise(f); setVal(String(f.current)); setReason(""); }} title="Propose / approve forecast revision"><Pencil size={11} /></button>
                    <button className="btn-ghost h-6" onClick={() => applyToModel(f)} disabled={!f.linkedCell} title="Apply approved forecast to a linked model scenario"><FlaskConical size={11} /></button>
                  </td>
                </tr>
              );
            })}
            {!forecasts.length && (
              <tr><td colSpan={8} className="text-center text-subtle py-4">No monitored assumptions. Add one to start monitoring.</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="px-3 py-1.5 border-t border-border flex items-center">
        <span className="text-2xs text-subtle">Actuals update from observations; approved forecasts change only via an explicit, logged revision. The original forecast is always preserved.</span>
        <button className="btn-ghost ml-auto" onClick={() => setAdding(true)}><Plus size={12} /> Monitored assumption</button>
      </div>
      <Modal open={!!revise} onClose={() => setRevise(null)} title={`Revise forecast: ${revise?.label ?? ""}`}>
        {revise && (
          <div className="space-y-2">
            <div className="text-sm text-muted">Original {fmtByUnit(revise.original, revise.unit, 2)} · current {fmtByUnit(revise.current, revise.unit, 2)}</div>
            <Field label="New approved value (decimal for %)"><input className="input font-mono" value={val} onChange={(e) => setVal(e.target.value)} /></Field>
            <Field label="Reasoning (required)"><textarea className="input h-16 py-1" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="flex justify-end gap-1">
              <button className="btn" onClick={() => setRevise(null)}>Cancel</button>
              <button className="btn-primary" disabled={!Number.isFinite(+val) || reason.trim().length < 5} onClick={() => { ws.reviseForecast(revise.id, +val, reason, "analyst"); setRevise(null); toast("Forecast revision approved and logged", "pos"); }}>Approve revision</button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={adding} onClose={() => setAdding(false)} title="Add monitored assumption">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Label"><input className="input" value={nf.label} onChange={(e) => setNf({ ...nf, label: e.target.value })} /></Field>
          <Field label="Metric id" hint="must match observations, e.g. ebitda_margin"><input className="input font-mono" value={nf.metric} onChange={(e) => setNf({ ...nf, metric: e.target.value })} /></Field>
          <Field label="Forecast (decimal for %)"><input className="input font-mono" value={nf.value} onChange={(e) => setNf({ ...nf, value: e.target.value })} /></Field>
          <Field label="Unit"><select className="input" value={nf.unit} onChange={(e) => setNf({ ...nf, unit: e.target.value })}><option>%</option><option>USD</option><option>USD/share</option><option>x</option><option>count</option></select></Field>
          <Field label="Linked cell (optional)"><input className="input font-mono" placeholder="Assumptions!F10" value={nf.cell} onChange={(e) => setNf({ ...nf, cell: e.target.value })} /></Field>
        </div>
        <div className="flex justify-end mt-3">
          <button className="btn-primary" disabled={!nf.label || !nf.metric || !Number.isFinite(+nf.value) || nf.value === ""} onClick={() => {
            ws.upsertForecast({ id: uid("f"), thesisId: thesis.id, metric: nf.metric, label: nf.label, original: +nf.value, current: +nf.value, unit: nf.unit, frequency: "quarterly", linkedCell: nf.cell || undefined, revisions: [] });
            setAdding(false);
            setNf({ label: "", metric: "", value: "", unit: "%", cell: "" });
          }}>Add</button>
        </div>
      </Modal>
    </div>
  );
}
