"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Plus, Sparkles } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, BasisBadge, Callout, DataTable, Field, Metric, Panel, Spinner, Tabs, toast } from "@/components/ui";
import { StatementViewer } from "@/features/financials/StatementViewer";
import { PriceChart } from "@/features/markets/PriceChart";
import { Comparables } from "@/features/comparables/Comparables";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { useQuotes } from "@/features/research/useQuotes";
import { getFinancials, type CompanyFinancials } from "@/lib/data/client";
import { buildStatement, deriveMetrics } from "@/lib/data-providers/sec";
import { COVERAGE_STATUS_LABEL, type CoverageStatus, type KpiDefinition } from "@/lib/store/types";
import { fmtDate, fmtMm, fmtPct, fmtUsd, fmtByUnit, uid } from "@/lib/format";
import { SAMPLE_WORKBOOKS } from "@/lib/store/seed";
import companies from "@/fixtures/synthetic/companies.json";

type TabId = "overview" | "financials" | "chart" | "comps" | "models" | "thesis" | "notes";
const PROFILE = ["Business model", "Revenue generation & segments", "Industry structure", "Competitive positioning", "Management & capital allocation"];

function CompanyInner() {
  const { ticker: raw } = useParams<{ ticker: string }>();
  const ticker = decodeURIComponent(raw).toUpperCase();
  const params = useSearchParams();
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const quotes = useQuotes();
  const { setCtx, askClaude } = useAnalystContext();
  const [tab, setTab] = useState<TabId>((params.get("tab") as TabId) ?? "overview");
  const [fin, setFin] = useState<CompanyFinancials | null | undefined>(undefined);
  const cov = ws.coverage.find((c) => c.ticker === ticker);
  const synth = companies.companies.find((c) => c.ticker === ticker);
  const thesis = ws.theses.find((t) => t.ticker === ticker);

  useEffect(() => {
    getFinancials(ticker).then(setFin);
  }, [ticker]);
  useEffect(() => setCtx({ page: "company", ticker, workbookId: undefined, workbookName: undefined, selectedCell: undefined, thesisId: thesis?.id }), [ticker, setCtx, thesis?.id]);

  const name = cov?.name ?? synth?.name ?? fin?.name ?? ticker;
  const q = quotes[ticker];
  const summary = useMemo(() => {
    if (!fin) return null;
    const inc = buildStatement(fin.observations, "income", "annual", { maxPeriods: 3 });
    const bal = buildStatement(fin.observations, "balance", "annual", { maxPeriods: 1 });
    const d = deriveMetrics(inc);
    const g = (id: string, i = -1, t = inc) => t.rows.find((r) => r.metric.id === id)?.cells.at(i)?.value ?? null;
    const rev = g("revenue");
    const prev = g("revenue", -2);
    return { period: inc.periods.at(-1)?.label, rev, growth: rev && prev ? rev / prev - 1 : null, ebitdaM: d.ebitdaMargin.values.at(-1) ?? null, netM: d.netMargin.values.at(-1) ?? null, netDebt: g("long_term_debt", -1, bal) !== null && g("cash", -1, bal) !== null ? g("long_term_debt", -1, bal)! - g("cash", -1, bal)! : null, eps: g("eps_diluted"), lastFiling: fin.filings[0] };
  }, [fin]);

  if (!hydrated) return <Spinner />;
  const models = SAMPLE_WORKBOOKS.filter((w) => w.ticker === ticker);
  return (
    <div className="pb-6">
      <PageHeader
        title={
          <>
            <span className="font-mono text-accent">{ticker}</span>
            <span>{name}</span>
          </>
        }
        badges={<BasisBadge basis={cov?.dataBasis ?? (synth ? "synthetic" : "sec")} />}
        sub={
          <span className="flex items-center gap-3 flex-wrap">
            <span>{cov?.industry ?? synth?.industry ?? fin?.sic ?? ""}</span>
            {q ? (
              <span className="font-mono">
                {fmtUsd(q.price)}
                {q.prevClose && <span className={q.price >= q.prevClose ? "text-pos ml-1" : "text-neg ml-1"}>{fmtPct(q.price / q.prevClose - 1, 2)}</span>}
                <span className="text-2xs text-subtle ml-1">{q.basis === "synthetic" ? "synthetic close" : "analyst-entered"} {q.asOf}</span>
              </span>
            ) : (
              <span className="text-2xs text-subtle">No authorised price data</span>
            )}
            {fin?.basis === "sec" && <span className="text-2xs text-subtle">SEC CIK {fin.cik} · {fin.mode === "snapshot" ? `snapshot retrieved ${fin.retrievedAt}` : "live"}</span>}
          </span>
        }
        actions={
          <>
            {cov ? (
              <select className="input" value={cov.status} onChange={(e) => ws.updateCoverage(ticker, { status: e.target.value as CoverageStatus })} aria-label="Research status">
                {Object.entries(COVERAGE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            ) : (
              <button
                className="btn-primary"
                onClick={() => {
                  ws.addCoverage({ ticker, name, sector: synth?.sector ?? "—", industry: fin?.sic, status: "screening", positionStatus: "none", addedAt: new Date().toISOString().slice(0, 10), dataBasis: synth ? "synthetic" : "sec", cik: fin?.cik });
                  toast(`${ticker} added to coverage (research only — no position implied)`, "pos");
                }}
              >
                <Plus size={13} /> Initiate coverage
              </button>
            )}
            <button className="btn" onClick={() => askClaude(`Explain ${ticker}'s business model and revenue drivers, citing the financial data.`)}>
              <Sparkles size={12} /> Ask Claude
            </button>
          </>
        }
      />
      <div className="px-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "overview", label: "Overview" },
            { id: "financials", label: "Financial statements" },
            { id: "chart", label: "Price chart" },
            { id: "comps", label: "Comparables" },
            { id: "models", label: "Models" },
            { id: "thesis", label: "Thesis & monitoring" },
            { id: "notes", label: "Sources & notes" },
          ]}
        />
      </div>
      <div className="px-4 py-3 space-y-3">
        {tab === "overview" && (
          <>
            <div className="panel grid grid-cols-2 md:grid-cols-6 divide-x divide-border">
              <Metric label={`Revenue ${summary?.period ?? ""}`} value={summary ? `$${fmtMm(summary.rev, 0)}mm` : "—"} />
              <Metric label="Revenue growth" value={fmtPct(summary?.growth)} />
              <Metric label="EBITDA margin (derived)" value={fmtPct(summary?.ebitdaM)} />
              <Metric label="Net margin" value={fmtPct(summary?.netM)} />
              <Metric label="Diluted EPS" value={fmtUsd(summary?.eps)} />
              <Metric label="Net debt" value={summary?.netDebt !== null && summary?.netDebt !== undefined ? `$${fmtMm(summary.netDebt, 0)}mm` : "—"} sub={summary?.lastFiling ? `Latest filing ${summary.lastFiling.form} ${fmtDate(summary.lastFiling.filed)}` : undefined} mono />
            </div>
            <div className="grid lg:grid-cols-2 gap-3">
              <Panel title="Company profile">
                <div className="p-3 space-y-2">
                  {synth?.description && <p className="text-sm text-muted">{synth.description}</p>}
                  {!synth && <p className="text-sm text-muted">{name} — {fin?.sic}. Fiscal year end {fin?.fiscalYearEnd}. Financial statements from SEC EDGAR XBRL.</p>}
                  <ProfileEditor ticker={ticker} />
                </div>
              </Panel>
              <div className="space-y-3">
                <Panel title="Price (1Y)">
                  <PriceChart ticker={ticker} height={220} />
                </Panel>
                <KpiPanel ticker={ticker} />
              </div>
            </div>
          </>
        )}
        {tab === "financials" && (
          <Panel title="Financial statements">
            <StatementViewer ticker={ticker} initialMetric={params.get("metric") ?? undefined} />
          </Panel>
        )}
        {tab === "chart" && (
          <Panel title="Share price">
            <PriceChart ticker={ticker} />
          </Panel>
        )}
        {tab === "comps" && (
          <Panel title="Comparable company analysis">
            <Comparables ticker={ticker} />
          </Panel>
        )}
        {tab === "models" && (
          <Panel title="Financial models">
            <div className="divide-y divide-border">
              {models.map((m) => (
                <Link key={m.id} href={`/lab/${m.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-elevated">
                  <FileSpreadsheet size={14} className="text-pos" /> {m.name} <Badge tone="warn">synthetic sample</Badge>
                </Link>
              ))}
              {ws.workbooks.filter((w) => w.ticker === ticker).map((m) => (
                <Link key={m.id} href={`/lab/${m.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-elevated">
                  <FileSpreadsheet size={14} className="text-chart" /> {m.name}
                </Link>
              ))}
              {!models.length && !ws.workbooks.some((w) => w.ticker === ticker) && (
                <div className="p-4 text-sm text-muted">
                  No models linked. <Link className="text-chart" href="/lab?upload=1">Upload a workbook</Link> or build a <Link className="text-chart" href={`/lab/native?ticker=${encodeURIComponent(ticker)}`}>native DCF</Link>.
                </div>
              )}
            </div>
          </Panel>
        )}
        {tab === "thesis" && (
          <Panel title="Investment thesis">
            {thesis ? (
              <div className="p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-md">{thesis.draft.title}</span>
                  <Badge tone={thesis.status === "approved" ? "pos" : "neutral"}>{thesis.status}</Badge>
                  <Link className="btn ml-auto" href={`/thesis/${thesis.id}`}>Open thesis</Link>
                </div>
                <p className="text-sm text-muted">{thesis.draft.summary}</p>
              </div>
            ) : ticker === "HCA" ? (
              <Callout title="Historical research case">The HCA 2024 illustrative thesis is available as a historical replay. <Link className="text-chart" href="/replay">Open replay</Link></Callout>
            ) : (
              <div className="p-4 text-sm text-muted">
                No thesis yet. <Link className="text-chart" href={`/thesis/new?ticker=${encodeURIComponent(ticker)}`}>Create an investment thesis</Link> — coverage does not imply a position.
              </div>
            )}
          </Panel>
        )}
        {tab === "notes" && <NotesAndSources ticker={ticker} fin={fin ?? null} />}
      </div>
    </div>
  );
}

function ProfileEditor({ ticker }: { ticker: string }) {
  const ws = useWorkspace();
  return (
    <div className="space-y-2">
      {PROFILE.map((sec) => {
        const note = ws.notes.find((n) => n.ticker === ticker && n.tags.includes(`profile:${sec}`));
        return (
          <Field key={sec} label={sec}>
            <textarea
              className="input h-14 py-1 resize-y"
              defaultValue={note?.body ?? ""}
              placeholder="Analyst notes (saved on blur)"
              onBlur={(e) => {
                const body = e.target.value.trim();
                if (note) ws.updateNote(note.id, { body });
                else if (body) ws.addNote({ ticker, title: sec, body, kind: "note", tags: [`profile:${sec}`] });
              }}
            />
          </Field>
        );
      })}
    </div>
  );
}

function KpiPanel({ ticker }: { ticker: string }) {
  const ws = useWorkspace();
  const kpis = ws.kpis.filter((k) => k.ticker === ticker);
  const [form, setForm] = useState({ label: "", unit: "%", disclosed: true, question: "" });
  const [obs, setObs] = useState({ kpi: "", period: "", value: "", source: "" });
  return (
    <Panel title="Operating KPIs">
      <div className="divide-y divide-border">
        {kpis.map((k) => {
          const series = ws.observations.filter((o) => o.company === ticker && o.metric === k.metric).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
          return (
            <div key={k.id} className="px-3 py-2">
              <div className="flex items-center gap-2 text-sm">
                {k.label}
                {!k.disclosed && <Badge tone="warn">not disclosed</Badge>}
                <span className="text-2xs text-subtle ml-auto">{k.frequency} · {k.unit}</span>
              </div>
              {k.disclosed ? (
                <div className="flex gap-3 flex-wrap font-mono text-xs text-muted mt-0.5">
                  {series.slice(-6).map((o) => (
                    <span key={o.period} title={`${o.source} · filed ${o.filed} · ${o.basis}`}>{o.period}: <span className="text-fg">{fmtByUnit(o.value, o.unit === "count" ? "count" : o.unit, o.unit === "count" ? 0 : 1)}</span></span>
                  ))}
                  {!series.length && <span className="text-subtle">No observations yet</span>}
                </div>
              ) : (
                <div className="text-xs text-warn mt-0.5">Unavailable — diligence question: {k.diligenceQuestion}</div>
              )}
            </div>
          );
        })}
      </div>
      <div className="p-2 border-t border-border grid grid-cols-2 gap-1.5">
        <input className="input" placeholder="New KPI (e.g. Admissions growth)" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
        <div className="flex gap-1">
          <select className="input w-20" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}><option>%</option><option>count</option><option>USD</option><option>x</option></select>
          <label className="text-2xs flex items-center gap-1"><input type="checkbox" checked={form.disclosed} onChange={(e) => setForm({ ...form, disclosed: e.target.checked })} />disclosed</label>
          <button className="btn" disabled={!form.label} onClick={() => {
            const metric = form.label.toLowerCase().replace(/[^a-z0-9]+/g, "_");
            ws.addKpi({ id: uid("kpi"), ticker, metric, label: form.label, unit: form.unit, frequency: "quarterly", disclosed: form.disclosed, diligenceQuestion: form.disclosed ? undefined : `Locate a primary-source disclosure for ${form.label}; until then it remains unavailable.` } satisfies KpiDefinition);
            setForm({ label: "", unit: "%", disclosed: true, question: "" });
          }}>Add</button>
        </div>
        <select className="input" value={obs.kpi} onChange={(e) => setObs({ ...obs, kpi: e.target.value })} aria-label="KPI for observation">
          <option value="">Record observation for…</option>
          {kpis.filter((k) => k.disclosed).map((k) => <option key={k.id} value={k.metric}>{k.label}</option>)}
        </select>
        <div className="flex gap-1">
          <input className="input w-24" placeholder="Q3 2026" value={obs.period} onChange={(e) => setObs({ ...obs, period: e.target.value })} />
          <input className="input w-20" placeholder="value" value={obs.value} onChange={(e) => setObs({ ...obs, value: e.target.value })} />
          <input className="input flex-1" placeholder="source (required)" value={obs.source} onChange={(e) => setObs({ ...obs, source: e.target.value })} />
          <button className="btn" disabled={!obs.kpi || !obs.period || !obs.source || !Number.isFinite(+obs.value)} onClick={() => {
            const k = kpis.find((x) => x.metric === obs.kpi)!;
            const qm = /Q([1-4])\s*(\d{4})/.exec(obs.period);
            const periodEnd = qm ? `${qm[2]}-${["03-31", "06-30", "09-30", "12-31"][+qm[1] - 1]}` : new Date().toISOString().slice(0, 10);
            ws.addObservation({ company: ticker, metric: k.metric, period: obs.period, periodEnd, value: k.unit === "%" && Math.abs(+obs.value) > 1 ? +obs.value / 100 : +obs.value, unit: k.unit, filed: new Date().toISOString().slice(0, 10), source: obs.source, basis: "manual", verification: "unverified" });
            setObs({ kpi: "", period: "", value: "", source: "" });
            toast("Observation recorded (manual, unverified)", "pos");
          }}>Save</button>
        </div>
      </div>
    </Panel>
  );
}

function NotesAndSources({ ticker, fin }: { ticker: string; fin: CompanyFinancials | null }) {
  const ws = useWorkspace();
  const notes = ws.notes.filter((n) => n.ticker === ticker && !n.tags.some((t) => t.startsWith("profile:")));
  const [draft, setDraft] = useState({ title: "", body: "", kind: "note" as const });
  return (
    <div className="grid lg:grid-cols-2 gap-3">
      <Panel title={`SEC filings (${fin?.filings.length ?? 0})`}>
        <DataTable
          rows={fin?.filings ?? []}
          rowKey={(f) => f.accn}
          exportName={`${ticker}_filings`}
          columns={[
            { id: "form", header: "Form", value: (f) => f.form, cell: (f) => f.form },
            { id: "period", header: "Period", value: (f) => f.reportDate, cell: (f) => fmtDate(f.reportDate) },
            { id: "filed", header: "Filed", value: (f) => f.filed, cell: (f) => fmtDate(f.filed) },
            { id: "accn", header: "Accession", value: (f) => f.accn, cell: (f) => <a className="font-mono text-xs text-chart hover:underline" href={f.url} target="_blank" rel="noreferrer noopener">{f.accn}</a> },
          ]}
          maxHeight={420}
          emptyText={fin?.basis === "synthetic" ? "Synthetic company — no SEC filings" : "No filings"}
        />
      </Panel>
      <Panel title={`Research notes (${notes.length})`}>
        <div className="p-2 space-y-1.5 border-b border-border">
          <input className="input w-full" placeholder="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <textarea className="input w-full h-16 py-1" placeholder="Observation, question, management commentary or follow-up task" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          <div className="flex gap-1">
            <select className="input" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as any })}>
              {["note", "question", "management", "observation", "risk", "task"].map((k) => <option key={k}>{k}</option>)}
            </select>
            <button className="btn-primary ml-auto" disabled={!draft.title} onClick={() => { ws.addNote({ ticker, title: draft.title, body: draft.body, kind: draft.kind, tags: [] }); setDraft({ title: "", body: "", kind: "note" }); }}>Add note</button>
          </div>
        </div>
        <div className="divide-y divide-border max-h-80 overflow-auto">
          {notes.map((n) => (
            <div key={n.id} className="px-3 py-2">
              <div className="flex items-center gap-2 text-sm"><Badge>{n.kind}</Badge>{n.title}<span className="ml-auto text-2xs text-subtle">{fmtDate(n.createdAt)}</span></div>
              <div className="text-xs text-muted whitespace-pre-wrap mt-0.5">{n.body}</div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export default function CompanyPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CompanyInner />
    </Suspense>
  );
}
