"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, Callout, cx, Field, Modal, Panel, Spinner, toast } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { fmtDate, today, uid } from "@/lib/format";
import type { Catalyst, CatalystStatus } from "@/lib/store/types";

const STATUS: CatalystStatus[] = ["identified", "pending", "in_progress", "delayed", "event_occurred", "impact_observed", "market_review", "invalidated", "expired"];
const TONE: Record<CatalystStatus, "pos" | "neg" | "warn" | "muted" | "chart"> = { identified: "muted", pending: "muted", in_progress: "chart", delayed: "neg", event_occurred: "chart", impact_observed: "pos", market_review: "warn", invalidated: "neg", expired: "muted" };

export default function CatalystsPage() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const setCtx = useAnalystContext((s) => s.setCtx);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ticker: "SYN.MHP", name: "", type: "earnings", start: today(), end: today(), evidence: "", impact: "" });
  useEffect(() => setCtx({ page: "catalysts" }), [setCtx]);
  const months = useMemo(() => {
    const out: string[] = [];
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 4);
    for (let i = 0; i < 12; i++) {
      out.push(d.toISOString().slice(0, 7));
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    return out;
  }, []);
  if (!hydrated) return <Spinner />;
  const span = (c: Catalyst) => {
    const s = months.findIndex((m) => m >= c.expectedStart.slice(0, 7));
    const e = months.findIndex((m) => m >= c.expectedEnd.slice(0, 7));
    return { s: s < 0 ? (c.expectedStart > months.at(-1)! ? 12 : 0) : s, e: e < 0 ? (c.expectedEnd > months.at(-1)! ? 11 : -1) : e };
  };
  const nowIdx = months.indexOf(today().slice(0, 7));
  const holdings = ws.theses.filter((t) => t.position && !t.position.exit);
  return (
    <div className="pb-6">
      <PageHeader title="Catalysts & Holding Periods" sub="Event occurrence, economic impact and market recognition are tracked as separate stages." actions={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={13} /> Add catalyst</button>} />
      <div className="px-4 space-y-3">
        <Panel title="Timeline (12 months)">
          <div className="overflow-x-auto">
            <div className="min-w-[900px]">
              <div className="grid grid-cols-[220px_repeat(12,minmax(0,1fr))] text-2xs text-subtle border-b border-border">
                <div className="px-3 py-1">Catalyst</div>
                {months.map((m, i) => <div key={m} className={cx("py-1 text-center border-l border-border", i === nowIdx && "text-accent")}>{m}</div>)}
              </div>
              {[...ws.catalysts.map((c) => ({ kind: "cat" as const, c })), ...holdings.map((t) => ({ kind: "hold" as const, t }))].map((row) => {
                if (row.kind === "hold") {
                  const t = row.t;
                  const idx = months.findIndex((m) => m >= t.position!.currentReviewDate.slice(0, 7));
                  return (
                    <div key={t.id} className="grid grid-cols-[220px_repeat(12,minmax(0,1fr))] h-8 items-center border-b border-border/50">
                      <div className="px-3 text-sm truncate"><span className="font-mono text-xs mr-1">{t.ticker}</span>Holding review</div>
                      {months.map((m, i) => <div key={m} className={cx("h-full border-l border-border/40 relative", i === nowIdx && "bg-accent/5")}>{i === idx && <span className="absolute inset-x-1 top-2 h-4 rounded-sm bg-warn/30 border border-warn text-[9px] text-warn px-1 truncate">{fmtDate(t.position!.currentReviewDate)}</span>}</div>)}
                    </div>
                  );
                }
                const c = row.c;
                const { s, e } = span(c);
                return (
                  <div key={c.id} className="grid grid-cols-[220px_repeat(12,minmax(0,1fr))] h-8 items-center border-b border-border/50">
                    <div className="px-3 text-sm truncate" title={c.name}><span className="font-mono text-xs mr-1">{c.ticker}</span>{c.name}</div>
                    {months.map((m, i) => (
                      <div key={m} className={cx("h-full border-l border-border/40 relative", i === nowIdx && "bg-accent/5")}>
                        {i >= s && i <= e && <span className={cx("absolute inset-x-0 top-2 h-4", c.status === "delayed" ? "bg-neg/30" : c.status === "impact_observed" ? "bg-pos/30" : "bg-chart/30", i === s && "rounded-l-sm ml-1", i === e && "rounded-r-sm mr-1")} />}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>
        <Panel title={`Catalysts (${ws.catalysts.length})`}>
          <table className="tbl">
            <thead><tr><th>Company</th><th>Catalyst</th><th>Type</th><th>Window</th><th>Status</th><th>1 · Event occurred</th><th>2 · Economic impact</th><th>3 · Market recognition</th><th>Required evidence</th></tr></thead>
            <tbody>
              {ws.catalysts.map((c) => (
                <tr key={c.id}>
                  <td className="font-mono text-xs"><Link href={`/company?t=${encodeURIComponent(c.ticker)}`}>{c.ticker}</Link></td>
                  <td className="max-w-[220px] truncate" title={c.name}>{c.name}</td>
                  <td className="text-xs text-muted">{c.type.replace(/_/g, " ")}</td>
                  <td className="text-xs">{fmtDate(c.expectedStart)} – {fmtDate(c.expectedEnd)}</td>
                  <td>
                    <select className="input h-6" value={c.status} onChange={(e) => { const note = prompt("Note / evidence for this status change") ?? ""; ws.setCatalystStatus(c.id, e.target.value as CatalystStatus, note); toast("Catalyst status updated", "pos"); }} aria-label="Catalyst status">
                      {STATUS.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
                    </select>
                  </td>
                  <td className="text-xs">{c.stages.eventOccurred ? <Badge tone="chart">{fmtDate(c.stages.eventOccurred)}</Badge> : <span className="text-subtle">—</span>}</td>
                  <td className="text-xs">{c.stages.impactObserved ? <Badge tone="pos">{fmtDate(c.stages.impactObserved)}</Badge> : <span className="text-subtle">—</span>}</td>
                  <td className="text-xs"><Badge tone={TONE[c.stages.marketRecognition === "under_review" ? "market_review" : "pending"]}>{(c.stages.marketRecognition ?? "not_assessed").replace(/_/g, " ")}</Badge></td>
                  <td className="text-xs text-muted max-w-[220px] truncate" title={c.requiredEvidence}>{c.requiredEvidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-3 py-2 border-t border-border"><Callout>A catalyst event can occur without the expected economic impact, and impact can occur without market recognition. Market recognition requires authorised price data and analyst judgement; it is never inferred automatically.</Callout></div>
        </Panel>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Add catalyst">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Company"><select className="input" value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value })}>{ws.coverage.map((c) => <option key={c.ticker}>{c.ticker}</option>)}</select></Field>
          <Field label="Type"><select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{["earnings", "financial_target", "regulatory", "contract", "product_launch", "facility_opening", "management_change", "milestone"].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}</select></Field>
          <Field label="Name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Expected financial impact"><input className="input" value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value })} /></Field>
          <Field label="Expected from"><input className="input" type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></Field>
          <Field label="Expected by"><input className="input" type="date" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></Field>
          <Field label="Required evidence"><input className="input" value={form.evidence} onChange={(e) => setForm({ ...form, evidence: e.target.value })} /></Field>
        </div>
        <div className="flex justify-end mt-3">
          <button className="btn-primary" disabled={!form.name} onClick={() => {
            ws.upsertCatalyst({ id: uid("cat"), ticker: form.ticker, thesisId: ws.theses.find((t) => t.ticker === form.ticker)?.id, name: form.name, type: form.type, expectedStart: form.start, expectedEnd: form.end, status: "identified", stages: { marketRecognition: "not_assessed" }, requiredEvidence: form.evidence, linkedMetrics: [], expectedImpact: form.impact, history: [{ at: today(), status: "identified", note: "Created" }] });
            setOpen(false);
          }}>Add</button>
        </div>
      </Modal>
    </div>
  );
}
