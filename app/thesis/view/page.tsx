"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CheckCircle2, Sparkles, Trash2 } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, BasisBadge, Callout, Empty, Field, Modal, Panel, Spinner, Tabs, toast } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { AssumptionMonitorTable } from "@/features/thesis/AssumptionMonitorTable";
import { EarningsReview } from "@/features/thesis/EarningsReview";
import { RuleBuilder } from "@/features/thesis/RuleBuilder";
import { ThesisForm } from "@/features/thesis/ThesisForm";
import { describeCondition } from "@/lib/rule-engine";
import { fmtDate, fmtPct, fmtUsd } from "@/lib/format";
import { useQuotes } from "@/features/research/useQuotes";
import type { EvidenceItem, ThesisContent } from "@/lib/store/types";

type TabId = "monitor" | "thesis" | "earnings" | "rules" | "evidence" | "holding" | "versions";

export default function ThesisDetailPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <ThesisDetail />
    </Suspense>
  );
}

function ThesisDetail() {
  const id = useSearchParams().get("id") ?? "";
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const quotes = useQuotes();
  const { setCtx, askClaude } = useAnalystContext();
  const t = ws.theses.find((x) => x.id === id);
  const [tab, setTab] = useState<TabId>("monitor");
  const [editing, setEditing] = useState<ThesisContent | null>(null);
  const [reason, setReason] = useState("");
  const [pt, setPt] = useState<string>("");
  const [ext, setExt] = useState({ to: "", reason: "" });
  const [exit, setExit] = useState({ open: false, date: new Date().toISOString().slice(0, 10), price: "", reasoning: "" });
  const [ev, setEv] = useState({ summary: "", classification: "supporting" as EvidenceItem["classification"], pillar: "", sourceId: "" });

  useEffect(() => {
    if (t) setCtx({ page: "thesis", ticker: t.ticker, thesisId: t.id, workbookId: undefined, workbookName: undefined });
  }, [t, setCtx]);

  if (!hydrated) return <Spinner />;
  if (!t) return <Empty title="Thesis not found" action={<Link className="btn" href="/thesis">All theses</Link>} />;
  const q = quotes[t.ticker];
  const rules = ws.rules.filter((r) => r.thesisId === t.id);
  const forecasts = ws.forecasts.filter((f) => f.thesisId === t.id);
  const metrics = [...new Set([...forecasts.map((f) => f.metric), ...ws.observations.filter((o) => o.company === t.ticker).map((o) => o.metric)])];
  const p = t.position;
  const days = p ? Math.round((Date.parse(p.currentReviewDate) - Date.now()) / 86400000) : null;
  const evidence = ws.evidence.filter((e) => e.ticker === t.ticker);

  return (
    <div className="pb-6">
      <PageHeader
        title={<><span className="font-mono text-accent">{t.ticker}</span>{t.draft.title}</>}
        badges={<><Badge tone={t.status === "approved" ? "pos" : t.status === "draft" ? "warn" : "muted"}>{t.status}</Badge><BasisBadge basis={t.dataBasis} /><Badge>v{t.versions.length || 0}</Badge></>}
        sub={<span className="font-mono text-xs">Price target {fmtUsd(t.currentPriceTarget)} (original {fmtUsd(t.baseline?.currentPriceTarget)}) · price {q ? `${fmtUsd(q.price)} ${q.basis}` : "n/a"} · upside {q && t.currentPriceTarget ? fmtPct(t.currentPriceTarget / q.price - 1) : "—"}</span>}
        actions={
          <>
            {t.status === "draft" && <button className="btn-primary" onClick={() => { ws.approveThesis(t.id); toast("Approved — immutable baseline saved", "pos"); }}><CheckCircle2 size={13} /> Approve baseline</button>}
            <button className="btn" onClick={() => askClaude(`Challenge the ${t.ticker} investment thesis: identify missing evidence, weak causal reasoning, contradictory developments, alternative explanations and overly optimistic assumptions. Use the monitored assumptions and catalyst status.`)}><Sparkles size={12} /> Challenge thesis</button>
            <Link className="btn" href={`/reviews?ticker=${encodeURIComponent(t.ticker)}`}>Holdings review</Link>
          </>
        }
      />
      <div className="px-4">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: "monitor", label: "Assumption monitor" }, { id: "earnings", label: "Earnings review" }, { id: "rules", label: `Rules (${rules.length})` }, { id: "thesis", label: "Thesis & pillars" }, { id: "evidence", label: `Evidence (${evidence.length})` }, { id: "holding", label: "Holding period" }, { id: "versions", label: "Versions" }]} />
      </div>
      <div className="px-4 py-3 space-y-3">
        {tab === "monitor" && (
          <Panel title="Monitored assumptions">
            <AssumptionMonitorTable thesis={t} />
          </Panel>
        )}
        {tab === "earnings" && <Panel title="Earnings analysis"><EarningsReview thesis={t} /></Panel>}
        {tab === "rules" && (
          <div className="grid xl:grid-cols-2 gap-3">
            <Panel title="Active monitoring rules">
              <div className="divide-y divide-border">
                {rules.map((r) => (
                  <div key={r.id} className="px-3 py-2">
                    <div className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={r.enabled} onChange={(e) => ws.upsertRule({ ...r, enabled: e.target.checked })} aria-label="Enabled" />
                      {r.name}
                      <Badge tone={r.severity === "high" ? "neg" : r.severity === "medium" ? "warn" : "muted"}>{r.severity}</Badge>
                      <button className="btn-ghost h-6 ml-auto" onClick={() => ws.removeRule(r.id)} aria-label="Delete rule"><Trash2 size={11} /></button>
                    </div>
                    <div className="font-mono text-2xs text-muted mt-0.5">{describeCondition(r.condition)} → {r.action.replace(/_/g, " ")}</div>
                  </div>
                ))}
                {!rules.length && <div className="p-4 text-sm text-muted">No rules yet.</div>}
              </div>
            </Panel>
            <Panel title="Rule builder">
              <div className="p-3">
                <RuleBuilder companyId={t.ticker} thesisId={t.id} forecasts={forecasts} metrics={metrics.length ? metrics : ["revenue_growth_yoy"]} onSave={(r) => { ws.upsertRule(r); toast("Rule saved — runs on the next monitoring pass", "pos"); }} />
              </div>
            </Panel>
          </div>
        )}
        {tab === "thesis" && (
          <div className="space-y-3">
            {editing ? (
              <>
                <ThesisForm value={editing} onChange={setEditing} metrics={metrics} />
                <Panel title="Save as new version">
                  <div className="p-3 grid md:grid-cols-3 gap-2 items-end">
                    <Field label="Reason for revision (required)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                    <Field label="Current price target ($)"><input className="input font-mono" value={pt} onChange={(e) => setPt(e.target.value)} /></Field>
                    <div className="flex gap-1 justify-end">
                      <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
                      <button className="btn-primary" disabled={reason.trim().length < 5} onClick={() => { ws.reviseThesis(t.id, editing, reason, pt === "" ? t.currentPriceTarget : +pt); setEditing(null); toast("New thesis version saved; baseline unchanged", "pos"); }}>Save version</button>
                    </div>
                  </div>
                </Panel>
              </>
            ) : (
              <Panel title="Current thesis" actions={<button className="btn" onClick={() => { setEditing(structuredClone(t.draft)); setPt(String(t.currentPriceTarget ?? "")); setReason(""); }}>Revise</button>}>
                <div className="p-3 grid md:grid-cols-2 gap-3 text-sm">
                  <div className="space-y-2">
                    <p>{t.draft.summary}</p>
                    <div><span className="label">Market expectations</span><div className="text-muted">{t.draft.marketExpectations}</div></div>
                    <div><span className="label">Variant perception</span><div className="text-muted">{t.draft.variantPerception}</div></div>
                    <div><span className="label">Invalidation</span><div className="text-muted">{t.draft.invalidation}</div></div>
                    <div><span className="label">Exit review criteria</span><div className="text-muted">{t.draft.exitCriteria}</div></div>
                    <div><span className="label">Risks</span><ul className="list-disc pl-4 text-muted">{t.draft.risks.map((r) => <li key={r}>{r}</li>)}</ul></div>
                  </div>
                  <div className="space-y-2">
                    {t.draft.pillars.map((pl, i) => (
                      <div key={pl.id} className="border border-border rounded p-2">
                        <div className="text-sm"><span className="label mr-1">P{i + 1}</span>{pl.claim}</div>
                        <div className="text-2xs text-subtle">{[pl.linkedMetric && `metric ${pl.linkedMetric}`, pl.linkedCell && `cell ${pl.linkedCell}`, pl.targetPeriod].filter(Boolean).join(" · ")}</div>
                        <div className="text-2xs mt-1">
                          {evidence.filter((e) => e.link.id === pl.id).map((e) => <Badge key={e.id} tone={e.classification === "supporting" ? "pos" : e.classification === "contradictory" ? "neg" : "muted"}>{e.classification}</Badge>)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>
            )}
          </div>
        )}
        {tab === "evidence" && (
          <Panel title="Evidence ledger">
            <div className="p-3 grid md:grid-cols-4 gap-2 border-b border-border items-end">
              <Field label="Evidence summary"><input className="input" value={ev.summary} onChange={(e) => setEv({ ...ev, summary: e.target.value })} /></Field>
              <Field label="Classification"><select className="input" value={ev.classification} onChange={(e) => setEv({ ...ev, classification: e.target.value as any })}>{["supporting", "contradictory", "neutral", "inconclusive"].map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Linked pillar"><select className="input" value={ev.pillar} onChange={(e) => setEv({ ...ev, pillar: e.target.value })}><option value="">—</option>{t.draft.pillars.map((pl) => <option key={pl.id} value={pl.id}>{pl.claim.slice(0, 40)}</option>)}</select></Field>
              <Field label="Source"><select className="input" value={ev.sourceId} onChange={(e) => setEv({ ...ev, sourceId: e.target.value })}><option value="">—</option>{ws.sources.filter((s) => !s.ticker || s.ticker === t.ticker).map((s) => <option key={s.id} value={s.id}>{s.title.slice(0, 40)}</option>)}</select></Field>
              <button className="btn-primary md:col-span-4 justify-self-end" disabled={!ev.summary || !ev.pillar} onClick={() => { ws.addEvidence({ ticker: t.ticker, sourceId: ev.sourceId || undefined, summary: ev.summary, classification: ev.classification, link: { type: "pillar", id: ev.pillar } }); setEv({ ...ev, summary: "" }); }}>Add evidence</button>
            </div>
            <div className="divide-y divide-border">
              {evidence.map((e) => (
                <div key={e.id} className="px-3 py-2 text-sm flex items-center gap-2">
                  <Badge tone={e.classification === "supporting" ? "pos" : e.classification === "contradictory" ? "neg" : "muted"}>{e.classification}</Badge>
                  <span className="flex-1">{e.summary}</span>
                  <span className="text-2xs text-subtle">{t.draft.pillars.find((pl) => pl.id === e.link.id)?.claim.slice(0, 30)} · {e.sourceId ? ws.sources.find((s) => s.id === e.sourceId)?.title.slice(0, 30) : "no source"}</span>
                </div>
              ))}
              {!evidence.length && <div className="p-4 text-sm text-muted">No evidence linked. Record supporting and contradictory evidence to counter confirmation bias.</div>}
            </div>
          </Panel>
        )}
        {tab === "holding" && (
          <Panel title="Holding period monitor">
            {p ? (
              <div className="p-3 grid md:grid-cols-2 gap-4 text-sm">
                <div className="space-y-1">
                  <Row k="Position entry" v={`${fmtDate(p.entryDate)} @ ${fmtUsd(p.entryPrice)}`} />
                  <Row k="Original horizon" v={`${p.horizonMonths} months`} />
                  <Row k="Original review date" v={fmtDate(p.originalReviewDate)} />
                  <Row k="Current review date" v={fmtDate(p.currentReviewDate)} />
                  <Row k="Days remaining" v={days !== null ? (days >= 0 ? `${days}` : `overdue ${-days}`) : "—"} tone={days !== null && days <= 30 ? "text-warn" : undefined} />
                  <Row k="Original / current target" v={`${fmtUsd(t.baseline?.currentPriceTarget)} / ${fmtUsd(t.currentPriceTarget)}`} />
                  <Row k="Expected return (at approval)" v={fmtPct(t.baseline?.content.expectedReturn)} />
                  <Row k="Price return since entry" v={q && p.entryPrice ? `${fmtPct(q.price / p.entryPrice - 1)} (${q.basis})` : "—"} />
                  {p.extensions.map((x) => <div key={x.at} className="text-xs text-muted">Extended {fmtDate(x.from)} → {fmtDate(x.to)} on {fmtDate(x.at)}: {x.reason}</div>)}
                  {p.exit && <Callout title="Position exited">{fmtDate(p.exit.date)} @ {fmtUsd(p.exit.price)} — {p.exit.reasoning}</Callout>}
                </div>
                {!p.exit && (
                  <div className="space-y-3">
                    <div className="border border-border rounded p-2 space-y-1.5">
                      <div className="label">Document an extension (original horizon preserved)</div>
                      <input className="input w-full" type="date" value={ext.to} onChange={(e) => setExt({ ...ext, to: e.target.value })} />
                      <input className="input w-full" placeholder="Reason (required)" value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} />
                      <button className="btn" disabled={!ext.to || ext.reason.length < 5} onClick={() => { ws.extendHolding(t.id, ext.to, ext.reason); setExt({ to: "", reason: "" }); toast("Extension documented", "pos"); }}>Extend review date</button>
                    </div>
                    <button className="btn" onClick={() => setExit({ ...exit, open: true })}>Record exit…</button>
                    <div className="text-2xs text-subtle">Equity Tracker never executes trades or instructs the analyst to sell.</div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 text-sm text-muted">No position recorded for this thesis.</div>
            )}
          </Panel>
        )}
        {tab === "versions" && (
          <Panel title="Version history">
            <div className="divide-y divide-border">
              {[...t.versions].reverse().map((v) => (
                <div key={v.version} className="px-3 py-2 text-sm">
                  <div className="flex items-center gap-2"><Badge>{`v${v.version}`}</Badge>{v.version === 1 && <Badge tone="pos">baseline (immutable)</Badge>}<span className="text-muted">{v.reason}</span><span className="text-2xs text-subtle ml-auto">{fmtDate(v.at)} · PT {fmtUsd(v.currentPriceTarget)}</span></div>
                  <div className="text-xs text-muted mt-1">{v.content.pillars.map((pl) => pl.claim).join(" · ")}</div>
                </div>
              ))}
              {!t.versions.length && <div className="p-4 text-sm text-muted">Draft — approve to create the baseline.</div>}
            </div>
          </Panel>
        )}
      </div>
      <Modal open={exit.open} onClose={() => setExit({ ...exit, open: false })} title="Record position exit">
        <div className="space-y-2">
          <Field label="Exit date"><input className="input" type="date" value={exit.date} onChange={(e) => setExit({ ...exit, date: e.target.value })} /></Field>
          <Field label="Exit price ($, from your records)"><input className="input font-mono" value={exit.price} onChange={(e) => setExit({ ...exit, price: e.target.value })} /></Field>
          <Field label="Exit reasoning"><textarea className="input h-16 py-1" value={exit.reasoning} onChange={(e) => setExit({ ...exit, reasoning: e.target.value })} /></Field>
          <div className="flex justify-end"><button className="btn-primary" disabled={exit.reasoning.length < 5} onClick={() => { ws.exitPosition(t.id, exit.date, exit.price ? +exit.price : null, exit.reasoning); setExit({ ...exit, open: false }); toast("Exit recorded — open Holdings Reviews to write the postmortem", "pos"); }}>Record exit</button></div>
        </div>
      </Modal>
    </div>
  );
}

function Row({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div className="flex justify-between border-b border-border/50 py-1">
      <span className="text-muted">{k}</span>
      <span className={`font-mono ${tone ?? ""}`}>{v}</span>
    </div>
  );
}
