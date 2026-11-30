"use client";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { ArrowRight, FileSpreadsheet, History, Play } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, BasisBadge, DataTable, Metric, Panel, Spinner, severityTone, type Column } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { useQuotes } from "@/features/research/useQuotes";
import { assumptionCounts, assumptionView } from "@/lib/monitoring/assumptions";
import { COVERAGE_STATUS_LABEL, type CoverageRecord } from "@/lib/store/types";
import { fmtDate, fmtPct, fmtUsd, signClass, today } from "@/lib/format";
import { SAMPLE_WORKBOOKS } from "@/lib/store/seed";

export default function OverviewPage() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const quotes = useQuotes();
  const setCtx = useAnalystContext((s) => s.setCtx);
  useEffect(() => setCtx({ page: "overview", ticker: undefined, workbookId: undefined, workbookName: undefined, selectedCell: undefined, thesisId: undefined }), [setCtx]);

  const views = useMemo(() => ws.forecasts.map((f) => assumptionView(ws, f, ws.theses.find((t) => t.id === f.thesisId)?.ticker ?? "")), [ws]);
  const counts = assumptionCounts(views);
  const asOf = today();
  const upcoming = ws.catalysts.filter((c) => c.expectedEnd >= asOf && !["impact_observed", "invalidated", "expired"].includes(c.status)).sort((a, b) => a.expectedStart.localeCompare(b.expectedStart));
  const deadlines = ws.theses.filter((t) => t.position && !t.position.exit).map((t) => ({ t, days: Math.round((Date.parse(t.position!.currentReviewDate) - Date.parse(asOf)) / 86400000) }));
  const material = ws.alerts.filter((a) => a.status !== "resolved" && (a.severity === "high" || a.severity === "medium"));

  const rows = ws.coverage.filter((c) => c.status !== "archived");
  const cols: Column<CoverageRecord>[] = [
    { id: "ticker", header: "Ticker", value: (r) => r.ticker, cell: (r) => <Link className="font-mono text-chart hover:underline" href={`/company?t=${encodeURIComponent(r.ticker)}`}>{r.ticker}</Link> },
    { id: "name", header: "Company", value: (r) => r.name, cell: (r) => <span className="truncate">{r.name}</span> },
    { id: "sector", header: "Sector", value: (r) => r.industry ?? r.sector, cell: (r) => <span className="text-muted">{r.industry ?? r.sector}</span> },
    { id: "status", header: "Research status", value: (r) => COVERAGE_STATUS_LABEL[r.status], cell: (r) => COVERAGE_STATUS_LABEL[r.status] },
    { id: "pos", header: "Position", value: (r) => r.positionStatus, cell: (r) => (r.positionStatus === "active" ? <Badge tone="accent">Active</Badge> : r.positionStatus === "exited" ? <Badge>Exited</Badge> : <span className="text-subtle">None</span>) },
    { id: "price", header: "Price", align: "right", value: (r) => quotes[r.ticker]?.price ?? null, cell: (r) => (quotes[r.ticker] ? <span title={`${quotes[r.ticker].source} · ${quotes[r.ticker].asOf}`}>{fmtUsd(quotes[r.ticker].price)}</span> : <span className="text-subtle" title="No authorised market data">n/a</span>) },
    { id: "pt0", header: "Original PT", align: "right", value: (r) => thesisFor(r.ticker)?.baseline?.currentPriceTarget ?? null, cell: (r) => fmtUsd(thesisFor(r.ticker)?.baseline?.currentPriceTarget) },
    { id: "pt", header: "Current PT", align: "right", value: (r) => thesisFor(r.ticker)?.currentPriceTarget ?? null, cell: (r) => fmtUsd(thesisFor(r.ticker)?.currentPriceTarget) },
    {
      id: "upside",
      header: "Upside",
      align: "right",
      value: (r) => upside(r.ticker),
      cell: (r) => <span className={signClass(upside(r.ticker))}>{fmtPct(upside(r.ticker))}</span>,
    },
    { id: "horizon", header: "Horizon", value: (r) => thesisFor(r.ticker)?.position?.currentReviewDate ?? null, cell: (r) => fmtDate(thesisFor(r.ticker)?.position?.currentReviewDate) },
    {
      id: "cat",
      header: "Catalysts",
      value: (r) => ws.catalysts.filter((c) => c.ticker === r.ticker).length,
      cell: (r) => {
        const cs = ws.catalysts.filter((c) => c.ticker === r.ticker);
        if (!cs.length) return <span className="text-subtle">—</span>;
        const done = cs.filter((c) => ["event_occurred", "impact_observed", "market_review"].includes(c.status)).length;
        return <span className="font-mono">{done}/{cs.length}</span>;
      },
    },
    { id: "disc", header: "Latest disclosure", value: (r) => latestDisclosure(r.ticker), cell: (r) => fmtDate(latestDisclosure(r.ticker)) },
    {
      id: "review",
      header: "Review",
      value: (r) => openAlerts(r.ticker),
      cell: (r) => (openAlerts(r.ticker) ? <Badge tone="warn">{openAlerts(r.ticker)} open</Badge> : <span className="text-subtle">Clear</span>),
    },
    { id: "basis", header: "Data", value: (r) => r.dataBasis, cell: (r) => <BasisBadge basis={r.dataBasis} />, hidden: false },
  ];
  function thesisFor(t: string) {
    return ws.theses.find((x) => x.ticker === t);
  }
  function upside(t: string) {
    const pt = thesisFor(t)?.currentPriceTarget;
    const q = quotes[t]?.price;
    return pt && q ? pt / q - 1 : null;
  }
  function latestDisclosure(t: string) {
    const o = ws.observations.filter((x) => x.company === t).map((x) => x.filed);
    return o.length ? o.sort().at(-1)! : null;
  }
  function openAlerts(t: string) {
    return ws.alerts.filter((a) => a.ticker === t && (a.status === "unread" || a.status === "read")).length;
  }

  if (!hydrated) return <Spinner label="Loading workspace…" />;
  return (
    <div className="pb-6">
      <PageHeader
        title="Research Overview"
        sub={`Workspace as of ${fmtDate(asOf)} · ${ws.mode === "demo" ? "public demonstration (data resets per browser)" : "private workspace"}`}
        actions={
          <>
            <Link href="/lab/model?id=wb-master" className="btn-primary">
              <FileSpreadsheet size={13} /> Open sample model
            </Link>
            <Link href="/replay" className="btn">
              <History size={13} /> HCA historical replay
            </Link>
            <Link href="/company?t=SYN.MHP" className="btn">
              <Play size={13} /> Research terminal
            </Link>
          </>
        }
      />
      <div className="px-4 grid gap-3">
        <div className="panel grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 divide-x divide-border">
          <Metric label="Active coverage" value={rows.length} sub={`${ws.coverage.filter((c) => c.positionStatus === "active").length} active position(s)`} />
          <Metric label="Active theses" value={ws.theses.filter((t) => t.status === "approved").length} />
          <Metric label="Monitored assumptions" value={views.length} sub={`${ws.rules.filter((r) => r.enabled).length} rules`} />
          <Metric label="Supported" value={counts.supported} tone="text-pos" />
          <Metric label="Breached" value={counts.breached} tone={counts.breached ? "text-neg" : undefined} />
          <Metric label="Unresolved / untested" value={`${counts.unresolved} / ${counts.untested}`} tone={counts.unresolved ? "text-warn" : undefined} />
          <Metric label="Open material alerts" value={material.length} tone={material.length ? "text-warn" : undefined} />
          <Metric label="Last monitoring pass" value={ws.syncs[0] ? new Date(ws.syncs[0].at).toLocaleTimeString() : "—"} sub={ws.syncs[0] ? `${ws.syncs[0].alertsCreated} new alert(s)` : "not run"} mono={false} />
        </div>

        <Panel title="Coverage" actions={<Link href="/coverage" className="btn-ghost">Manage <ArrowRight size={12} /></Link>}>
          <DataTable rows={rows} columns={cols} rowKey={(r) => r.ticker} exportName="coverage" exportSource="Equity Tracker workspace (SYN.* tickers are synthetic; prices for real tickers only when analyst-entered)" />
        </Panel>

        <div className="grid lg:grid-cols-3 gap-3">
          <Panel title="Material alerts" actions={<Link href="/alerts" className="btn-ghost">Alert Center <ArrowRight size={12} /></Link>}>
            <div className="divide-y divide-border max-h-72 overflow-auto">
              {material.slice(0, 8).map((a) => (
                <Link key={a.id} href={`/alerts?id=${a.id}`} className="block px-3 py-2 hover:bg-elevated">
                  <div className="flex items-center gap-2">
                    <Badge tone={severityTone(a.severity)}>{a.severity}</Badge>
                    <span className="font-mono text-xs">{a.ticker}</span>
                    <span className="text-2xs text-subtle ml-auto">{fmtDate(a.createdAt)}</span>
                  </div>
                  <div className="text-sm mt-0.5">{a.title}</div>
                  {a.actual && <div className="text-xs text-muted truncate">Actual {a.actual}{a.expected ? ` · expected ${a.expected}` : ""}</div>}
                </Link>
              ))}
              {!material.length && <div className="p-4 text-sm text-muted">No open material alerts.</div>}
            </div>
          </Panel>
          <Panel title="Upcoming catalysts" actions={<Link href="/catalysts" className="btn-ghost">Calendar <ArrowRight size={12} /></Link>}>
            <div className="divide-y divide-border max-h-72 overflow-auto">
              {upcoming.slice(0, 8).map((c) => (
                <div key={c.id} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-mono text-xs">{c.ticker}</span>
                    <span className="truncate">{c.name}</span>
                  </div>
                  <div className="text-xs text-muted">
                    {fmtDate(c.expectedStart)} – {fmtDate(c.expectedEnd)} · {c.status.replace("_", " ")}
                  </div>
                </div>
              ))}
              {!upcoming.length && <div className="p-4 text-sm text-muted">No upcoming catalysts.</div>}
            </div>
          </Panel>
          <Panel title="Holding period deadlines">
            <div className="divide-y divide-border">
              {deadlines.map(({ t, days }) => (
                <Link key={t.id} href={`/thesis/view?id=${t.id}`} className="block px-3 py-2 hover:bg-elevated">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-mono text-xs">{t.ticker}</span>
                    <span className="truncate">{t.draft.title}</span>
                  </div>
                  <div className={days <= 30 ? "text-xs text-warn" : "text-xs text-muted"}>
                    Review {fmtDate(t.position!.currentReviewDate)} · {days >= 0 ? `${days} days remaining` : `${-days} days overdue`}
                  </div>
                </Link>
              ))}
              {!deadlines.length && <div className="p-4 text-sm text-muted">No active positions.</div>}
            </div>
            <div className="border-t border-border px-3 py-2">
              <div className="label mb-1">Financial models</div>
              {[...ws.workbooks.slice(0, 3).map((w) => ({ id: w.id, name: w.name, tag: "uploaded" })), ...SAMPLE_WORKBOOKS.slice(0, 3).map((w) => ({ id: w.id, name: w.name, tag: "sample" }))].map((w) => (
                <Link key={w.id} href={`/lab/model?id=${w.id}`} className="flex items-center gap-2 text-sm py-0.5 hover:text-fg text-muted">
                  <FileSpreadsheet size={12} /> <span className="truncate">{w.name}</span> <span className="text-2xs text-subtle ml-auto">{w.tag}</span>
                </Link>
              ))}
            </div>
          </Panel>
        </div>
        <div className="text-2xs text-subtle">
          SYN.* tickers are fictional companies with synthetic data. HCA, UHS, THC and CYH financial statements come from SEC EDGAR XBRL. Equity Tracker never executes trades.
        </div>
      </div>
    </div>
  );
}
