"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, Panel, Spinner } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { AssumptionMonitorTable } from "@/features/thesis/AssumptionMonitorTable";
import { RuleBuilder } from "@/features/thesis/RuleBuilder";
import { describeCondition } from "@/lib/rule-engine";
import { fmtDate } from "@/lib/format";

export default function MonitorPage() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const setCtx = useAnalystContext((s) => s.setCtx);
  const [builderFor, setBuilderFor] = useState<string>("");
  useEffect(() => setCtx({ page: "monitor", ticker: undefined, thesisId: undefined }), [setCtx]);
  if (!hydrated) return <Spinner />;
  const thesis = ws.theses.find((t) => t.id === builderFor) ?? ws.theses[0];
  return (
    <div className="pb-6">
      <PageHeader title="Assumption Monitor" sub="Investment logic expressed as monitorable conditions. Actuals update from observations; approved forecasts change only with analyst approval." actions={<Link className="btn" href="/replay">Historical replay</Link>} />
      <div className="px-4 space-y-3">
        {ws.theses.map((t) => (
          <Panel key={t.id} title={<span className="flex items-center gap-2"><span className="font-mono text-accent">{t.ticker}</span><Link href={`/thesis/view?id=${t.id}`} className="hover:text-chart">{t.draft.title}</Link></span>} actions={<Badge tone={t.status === "approved" ? "pos" : "warn"}>{t.status}</Badge>}>
            <AssumptionMonitorTable thesis={t} />
          </Panel>
        ))}
        <div className="grid xl:grid-cols-2 gap-3">
          <Panel title={`All rules (${ws.rules.length})`}>
            <table className="tbl">
              <thead><tr><th>On</th><th>Company</th><th>Rule</th><th>Condition</th><th>Action</th></tr></thead>
              <tbody>
                {ws.rules.map((r) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" checked={r.enabled} onChange={(e) => ws.upsertRule({ ...r, enabled: e.target.checked })} aria-label="Enabled" /></td>
                    <td className="font-mono text-xs">{r.companyId}</td>
                    <td className="max-w-[220px] truncate">{r.name}</td>
                    <td className="font-mono text-2xs text-muted max-w-[300px] truncate" title={describeCondition(r.condition)}>{describeCondition(r.condition)}</td>
                    <td className="text-xs">{r.action.replace(/_/g, " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Last monitoring pass: {ws.syncs[0] ? new Date(ws.syncs[0].at).toLocaleString() : "never"} · {ws.syncs[0]?.details[0]}</div>
          </Panel>
          <Panel title="Investment logic builder" actions={<select className="input h-6" value={thesis?.id ?? ""} onChange={(e) => setBuilderFor(e.target.value)} aria-label="Thesis">{ws.theses.map((t) => <option key={t.id} value={t.id}>{t.ticker} — {t.draft.title.slice(0, 30)}</option>)}</select>}>
            {thesis && (
              <div className="p-3">
                <RuleBuilder companyId={thesis.ticker} thesisId={thesis.id} forecasts={ws.forecasts.filter((f) => f.thesisId === thesis.id)} metrics={[...new Set(ws.observations.filter((o) => o.company === thesis.ticker).map((o) => o.metric))]} onSave={(r) => ws.upsertRule(r)} />
              </div>
            )}
          </Panel>
        </div>
        <Panel title="Synchronization history">
          <table className="tbl">
            <thead><tr><th>When</th><th>Kind</th><th>Status</th><th className="text-right">New alerts</th><th>Details</th></tr></thead>
            <tbody>
              {ws.syncs.slice(0, 10).map((s) => (
                <tr key={s.id}>
                  <td className="text-xs">{new Date(s.at).toLocaleString()}</td>
                  <td className="text-xs">{s.kind === "demo_local" ? "Browser (demo)" : s.kind}</td>
                  <td><Badge tone={s.status === "success" ? "pos" : "neg"}>{s.status}</Badge></td>
                  <td className="td-num">{s.alertsCreated}</td>
                  <td className="text-xs text-muted max-w-[600px] truncate" title={s.details.join("\n")}>{s.details.slice(0, 3).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">The public demo evaluates rules in your browser when you press Sync. Scheduled server-side monitoring (SEC filings → observations → rules → alerts) runs via /api/cron/monitor in a deployed private workspace; see docs/MONITORING.md. {fmtDate(new Date().toISOString())}</div>
        </Panel>
      </div>
    </div>
  );
}
