"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Plus } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, BasisBadge, Empty, Panel, Spinner } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { assumptionCounts, assumptionView } from "@/lib/monitoring/assumptions";
import { fmtDate, fmtUsd } from "@/lib/format";

export default function ThesesPage() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const setCtx = useAnalystContext((s) => s.setCtx);
  useEffect(() => setCtx({ page: "thesis", ticker: undefined, thesisId: undefined }), [setCtx]);
  if (!hydrated) return <Spinner />;
  return (
    <div className="pb-6">
      <PageHeader title="Investment Theses" sub="Approved theses are saved as immutable baselines; every later change is a new version." actions={<Link href="/thesis/new" className="btn-primary"><Plus size={13} /> New thesis</Link>} />
      <div className="px-4 grid lg:grid-cols-2 gap-3">
        {ws.theses.map((t) => {
          const views = ws.forecasts.filter((f) => f.thesisId === t.id).map((f) => assumptionView(ws, f, t.ticker));
          const c = assumptionCounts(views);
          return (
            <Panel key={t.id} title={<span className="flex items-center gap-2"><span className="font-mono text-accent">{t.ticker}</span>{t.draft.title}</span>} actions={<><BasisBadge basis={t.dataBasis} /><Badge tone={t.status === "approved" ? "pos" : t.status === "closed" ? "muted" : "warn"}>{t.status}</Badge></>}>
              <Link href={`/thesis/view?id=${t.id}`} className="block p-3 hover:bg-elevated/50 space-y-2">
                <p className="text-sm text-muted line-clamp-2">{t.draft.summary}</p>
                <div className="flex gap-4 text-xs font-mono">
                  <span>PT {fmtUsd(t.currentPriceTarget)}{t.baseline?.currentPriceTarget !== t.currentPriceTarget && <span className="text-subtle"> (orig {fmtUsd(t.baseline?.currentPriceTarget)})</span>}</span>
                  <span>v{t.versions.length}</span>
                  {t.position && <span>review {fmtDate(t.position.currentReviewDate)}</span>}
                </div>
                <div className="flex gap-1.5">
                  <Badge tone="pos">{c.supported} supported</Badge>
                  <Badge tone={c.breached ? "neg" : "muted"}>{c.breached} breached</Badge>
                  <Badge tone={c.unresolved ? "warn" : "muted"}>{c.unresolved} unresolved</Badge>
                  <Badge tone="muted">{c.untested} untested</Badge>
                </div>
              </Link>
            </Panel>
          );
        })}
        <Panel title={<span className="flex items-center gap-2"><span className="font-mono text-accent">HCA</span>Historical replay (illustrative)</span>} actions={<BasisBadge basis="sec" />}>
          <Link href="/replay" className="block p-3 hover:bg-elevated/50 text-sm text-muted">Volume-led growth with labour-cost normalisation — replay the 2024 filings step by step with look-ahead protection.</Link>
        </Panel>
        {!ws.theses.length && <Empty title="No theses yet" action={<Link href="/thesis/new" className="btn-primary">Create thesis</Link>} />}
      </div>
    </div>
  );
}
