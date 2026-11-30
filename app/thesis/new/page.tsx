"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Callout, Field, Panel, Spinner, toast } from "@/components/ui";
import { ThesisForm, emptyContent } from "@/features/thesis/ThesisForm";
import { useWorkspace } from "@/lib/store/workspace";
import { uid, today } from "@/lib/format";
import type { Thesis } from "@/lib/store/types";

const METRICS = ["revenue_growth_yoy", "ebitda_margin", "same_facility_visit_growth", "eps_diluted", "labor_pct_revenue", "facilities", "inpatient_mix", "revenue"];

function NewThesis() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const [ticker, setTicker] = useState(params.get("ticker") ?? ws.coverage[0]?.ticker ?? "");
  const [content, setContent] = useState(emptyContent());
  const [position, setPosition] = useState({ has: false, entryDate: today(), entryPrice: "", horizonMonths: 12 });
  if (!hydrated) return <Spinner />;
  const save = (approve: boolean) => {
    if (!ticker || !content.title.trim() || content.pillars.some((p) => !p.claim.trim())) return toast("Ticker, title and every pillar claim are required", "neg");
    const review = new Date(position.entryDate + "T00:00:00Z");
    review.setUTCMonth(review.getUTCMonth() + position.horizonMonths);
    const t: Thesis = {
      id: uid("thesis"),
      ticker,
      status: "draft",
      createdAt: today(),
      investmentDate: today(),
      baseline: null,
      versions: [],
      draft: { ...content, risks: content.risks.filter(Boolean) },
      currentPriceTarget: content.initialPriceTarget,
      position: position.has ? { entryDate: position.entryDate, entryPrice: position.entryPrice ? +position.entryPrice : null, horizonMonths: position.horizonMonths, originalReviewDate: review.toISOString().slice(0, 10), currentReviewDate: review.toISOString().slice(0, 10), extensions: [] } : null,
      dataBasis: ws.coverage.find((c) => c.ticker === ticker)?.dataBasis ?? "manual",
    };
    ws.upsertThesis(t);
    if (approve) ws.approveThesis(t.id);
    if (position.has) ws.updateCoverage(ticker, { positionStatus: "active", status: "active" });
    toast(approve ? "Thesis approved — immutable baseline saved" : "Draft saved", "pos");
    router.push(`/thesis/view?id=${t.id}`);
  };
  return (
    <div className="pb-6">
      <PageHeader title="New investment thesis" sub="Write testable pillars; link each to a metric and model cell so it can be monitored." actions={<><button className="btn" onClick={() => save(false)}>Save draft</button><button className="btn-primary" onClick={() => save(true)}>Approve & save baseline</button></>} />
      <div className="px-4 space-y-3">
        <Panel title="Company & position">
          <div className="p-3 grid md:grid-cols-5 gap-3 items-end">
            <Field label="Company">
              <select className="input" value={ticker} onChange={(e) => setTicker(e.target.value)}>
                {ws.coverage.map((c) => <option key={c.ticker} value={c.ticker}>{c.ticker} — {c.name}</option>)}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={position.has} onChange={(e) => setPosition({ ...position, has: e.target.checked })} /> Record a position plan</label>
            {position.has && (
              <>
                <Field label="Entry date"><input className="input" type="date" value={position.entryDate} onChange={(e) => setPosition({ ...position, entryDate: e.target.value })} /></Field>
                <Field label="Entry price ($)" hint="from your own records"><input className="input font-mono" value={position.entryPrice} onChange={(e) => setPosition({ ...position, entryPrice: e.target.value })} /></Field>
                <Field label="Holding period (months)"><input className="input font-mono" type="number" value={position.horizonMonths} onChange={(e) => setPosition({ ...position, horizonMonths: +e.target.value })} /></Field>
              </>
            )}
          </div>
          <div className="px-3 pb-3"><Callout>A thesis can exist without a position. Equity Tracker never executes trades.</Callout></div>
        </Panel>
        <ThesisForm value={content} onChange={setContent} metrics={METRICS} />
      </div>
    </div>
  );
}

export default function NewThesisPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <NewThesis />
    </Suspense>
  );
}
