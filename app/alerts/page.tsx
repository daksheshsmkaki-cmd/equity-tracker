"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, Callout, cx, Panel, Spinner, severityTone } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { fmtDate } from "@/lib/format";

function AlertsInner() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const params = useSearchParams();
  const setCtx = useAnalystContext((s) => s.setCtx);
  const [sel, setSel] = useState<string | null>(params.get("id"));
  const [filter, setFilter] = useState({ status: "open", severity: "all", ticker: "all", category: "all", minSeverity: "info" });
  useEffect(() => setCtx({ page: "alerts", ticker: undefined }), [setCtx]);
  const order = ["info", "low", "medium", "high"];
  const list = useMemo(
    () =>
      ws.alerts.filter(
        (a) =>
          (filter.status === "all" || (filter.status === "open" ? !["resolved", "acknowledged"].includes(a.status) && !(a.status === "snoozed" && a.snoozedUntil && a.snoozedUntil > new Date().toISOString().slice(0, 10)) : a.status === filter.status)) &&
          (filter.ticker === "all" || a.ticker === filter.ticker) &&
          (filter.category === "all" || a.category === filter.category) &&
          order.indexOf(a.severity) >= order.indexOf(filter.minSeverity),
      ),
    [ws.alerts, filter],
  );
  const a = ws.alerts.find((x) => x.id === sel) ?? list[0];
  useEffect(() => {
    if (a && a.status === "unread") ws.setAlertStatus(a.id, "read");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a?.id]);
  if (!hydrated) return <Spinner />;
  const thesis = a?.thesisId ? ws.theses.find((t) => t.id === a.thesisId) : undefined;
  return (
    <div className="pb-6 h-full flex flex-col">
      <PageHeader title="Alert Center" sub={`${ws.alerts.length} alerts · ${ws.alerts.filter((x) => x.status === "unread").length} unread · deduplicated by rule, period and result`} actions={<><button className="btn" onClick={ws.markAllRead}>Mark all read</button><button className="btn" onClick={() => ws.sync()}>Run monitoring pass</button></>} />
      <div className="px-4 flex gap-1.5 flex-wrap mb-2">
        <select className="input" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })} aria-label="Status"><option value="open">Open</option><option value="all">All</option><option value="unread">Unread</option><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option><option value="snoozed">Snoozed</option></select>
        <select className="input" value={filter.ticker} onChange={(e) => setFilter({ ...filter, ticker: e.target.value })} aria-label="Company"><option value="all">All companies</option>{[...new Set(ws.alerts.map((x) => x.ticker))].map((t) => <option key={t}>{t}</option>)}</select>
        <select className="input" value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })} aria-label="Category"><option value="all">All categories</option>{[...new Set(ws.alerts.map((x) => x.category))].map((t) => <option key={t} value={t}>{t.replace(/_/g, " ")}</option>)}</select>
        <select className="input" value={filter.minSeverity} onChange={(e) => setFilter({ ...filter, minSeverity: e.target.value })} aria-label="Materiality threshold"><option value="info">Materiality: all</option><option value="low">≥ low</option><option value="medium">≥ medium</option><option value="high">high only</option></select>
      </div>
      <div className="px-4 grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-3 flex-1 min-h-0">
        <Panel title={`${list.length} alerts`} bodyClass="overflow-auto">
          <div className="divide-y divide-border">
            {list.map((x) => (
              <button key={x.id} onClick={() => setSel(x.id)} className={cx("w-full text-left px-3 py-2 hover:bg-elevated", a?.id === x.id && "bg-elevated")}>
                <div className="flex items-center gap-2">
                  {x.status === "unread" && <span className="w-1.5 h-1.5 rounded-full bg-accent" />}
                  <Badge tone={severityTone(x.severity)}>{x.severity}</Badge>
                  <span className="font-mono text-xs">{x.ticker}</span>
                  <span className="text-2xs text-subtle ml-auto">{fmtDate(x.createdAt)}</span>
                </div>
                <div className={cx("text-sm mt-0.5", x.status === "unread" ? "text-fg" : "text-muted")}>{x.title}</div>
                <div className="text-2xs text-subtle">{x.category.replace(/_/g, " ")} · {x.status}</div>
              </button>
            ))}
            {!list.length && <div className="p-4 text-sm text-muted">No alerts match the filters.</div>}
          </div>
        </Panel>
        {a ? (
          <Panel title={<span className="flex items-center gap-2"><Badge tone={severityTone(a.severity)}>{a.severity}</Badge>{a.title}</span>}>
            <div className="p-3 space-y-3 text-sm">
              <div className="grid md:grid-cols-2 gap-x-6 gap-y-1">
                <Detail k="Company" v={<Link className="font-mono text-chart" href={`/company?t=${encodeURIComponent(a.ticker)}`}>{a.ticker}</Link>} />
                <Detail k="Category" v={a.category.replace(/_/g, " ")} />
                <Detail k="Timestamp" v={fmtDate(a.createdAt)} />
                <Detail k="Status" v={a.status} />
                <Detail k="Actual observed" v={a.actual ?? "—"} />
                <Detail k="Expected" v={a.expected ?? "—"} />
                <Detail k="Reporting period" v={a.period ?? "—"} />
                <Detail k="Related assumption" v={a.assumptionId ? ws.forecasts.find((f) => f.id === a.assumptionId)?.label ?? a.assumptionId : "—"} />
                <Detail k="Related thesis" v={thesis ? <Link className="text-chart" href={`/thesis/view?id=${thesis.id}`}>{thesis.draft.title}</Link> : "—"} />
                <Detail k="Source" v={a.source ? (a.source.startsWith("http") ? <a className="text-chart" href={a.source} target="_blank" rel="noreferrer noopener">{a.source}</a> : a.source) : "—"} />
              </div>
              <div><div className="label">Explanation</div><div className="text-muted">{a.explanation}</div></div>
              <Callout title="Suggested review action">{a.suggestedAction}</Callout>
              <div className="text-2xs text-subtle">Delivery: {(a.delivery ?? []).map((d) => `${d.channel} ${d.status}`).join(", ")}{ws.settings.emailAlerts ? "" : " · email not configured (EMAIL_API_KEY)"} · dedupe key <span className="font-mono">{a.dedupeKey}</span></div>
              <div className="flex gap-1 flex-wrap">
                <button className="btn" onClick={() => ws.setAlertStatus(a.id, "acknowledged")}>Acknowledge</button>
                <button className="btn" onClick={() => ws.setAlertStatus(a.id, "resolved")}>Resolve</button>
                <button className="btn" onClick={() => { const d = new Date(); d.setDate(d.getDate() + 7); ws.setAlertStatus(a.id, "snoozed", d.toISOString().slice(0, 10)); }}>Snooze 7 days</button>
                <button className="btn" onClick={() => ws.setAlertStatus(a.id, "unread")}>Mark unread</button>
              </div>
            </div>
          </Panel>
        ) : (
          <Panel title="Details"><div className="p-4 text-sm text-muted">Select an alert.</div></Panel>
        )}
      </div>
    </div>
  );
}

function Detail({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex gap-2 py-0.5 border-b border-border/40">
      <span className="text-muted w-36 shrink-0">{k}</span>
      <span className="min-w-0 break-words">{v}</span>
    </div>
  );
}

export default function AlertsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <AlertsInner />
    </Suspense>
  );
}

