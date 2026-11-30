"use client";
import { STATIC_SITE } from "@/lib/site";
import { REAL_COMPANIES } from "@/lib/store/seed";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, BasisBadge, DataTable, Modal, Panel, Spinner, toast, type Column } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { COVERAGE_STATUS_LABEL, type CoverageRecord, type CoverageStatus } from "@/lib/store/types";
import { fmtDate } from "@/lib/format";

function CoverageInner() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const setCtx = useAnalystContext((s) => s.setCtx);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ ticker: string; title: string; cik: number }[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");

  useEffect(() => setCtx({ page: "coverage", ticker: undefined }), [setCtx]);
  useEffect(() => {
    if (params.get("add") === "1") setOpen(true);
  }, [params]);
  useEffect(() => {
    if (!q.trim()) return setHits([]);
    if (STATIC_SITE) {
      const n = q.trim().toUpperCase();
      setHits(REAL_COMPANIES.filter((c) => c.ticker.startsWith(n) || c.name.toUpperCase().includes(n)).map((c) => ({ ticker: c.ticker, title: c.name, cik: c.cik })));
      return;
    }
    const t = setTimeout(() => fetch(`/api/sec/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).then((j) => setHits(j.results ?? [])).catch(() => setHits([])), 200);
    return () => clearTimeout(t);
  }, [q]);

  if (!hydrated) return <Spinner />;
  const rows = ws.coverage.filter((c) => statusFilter === "all" || c.status === statusFilter);
  const cols: Column<CoverageRecord>[] = [
    { id: "t", header: "Ticker", value: (r) => r.ticker, cell: (r) => <Link className="font-mono text-chart hover:underline" href={`/company?t=${encodeURIComponent(r.ticker)}`}>{r.ticker}</Link> },
    { id: "n", header: "Company", value: (r) => r.name, cell: (r) => r.name },
    { id: "i", header: "Industry", value: (r) => r.industry ?? r.sector, cell: (r) => <span className="text-muted">{r.industry ?? r.sector}</span> },
    {
      id: "s",
      header: "Research status",
      value: (r) => COVERAGE_STATUS_LABEL[r.status],
      cell: (r) => (
        <select className="input h-6" value={r.status} onChange={(e) => ws.updateCoverage(r.ticker, { status: e.target.value as CoverageStatus })} aria-label={`Status ${r.ticker}`}>
          {Object.entries(COVERAGE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      ),
    },
    { id: "p", header: "Position", value: (r) => r.positionStatus, cell: (r) => (r.positionStatus === "none" ? <span className="text-subtle">No position</span> : <Badge tone={r.positionStatus === "active" ? "accent" : "neutral"}>{r.positionStatus}</Badge>) },
    { id: "b", header: "Data", value: (r) => r.dataBasis, cell: (r) => <BasisBadge basis={r.dataBasis} /> },
    { id: "a", header: "Added", value: (r) => r.addedAt, cell: (r) => fmtDate(r.addedAt) },
    { id: "x", header: "", cell: (r) => <button className="btn-ghost h-6" aria-label={`Remove ${r.ticker}`} onClick={() => { if (confirm(`Remove ${r.ticker} from coverage?`)) ws.removeCoverage(r.ticker); }}><Trash2 size={11} /></button> },
  ];
  return (
    <div className="pb-6">
      <PageHeader
        title="Coverage Universe"
        sub="Research coverage is tracked separately from portfolio positions — adding a company does not imply an investment."
        actions={<button className="btn-primary" onClick={() => setOpen(true)}><Plus size={13} /> Initiate coverage</button>}
      />
      <div className="px-4">
        <Panel>
          <DataTable
            rows={rows}
            columns={cols}
            rowKey={(r) => r.ticker}
            exportName="coverage_universe"
            toolbar={
              <select className="input h-7" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter status">
                <option value="all">All statuses</option>
                {Object.entries(COVERAGE_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            }
          />
        </Panel>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Initiate coverage">
        <input className="input w-full" autoFocus placeholder="Search SEC EDGAR by ticker or company name" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="mt-2 divide-y divide-border max-h-80 overflow-auto">
          {hits.map((h) => {
            const exists = ws.coverage.some((c) => c.ticker === h.ticker);
            return (
              <div key={h.ticker} className="flex items-center gap-2 py-1.5">
                <span className="font-mono text-xs w-16">{h.ticker}</span>
                <span className="text-sm truncate flex-1">{h.title}</span>
                <span className="text-2xs text-subtle">CIK {h.cik}</span>
                <button
                  className="btn"
                  disabled={exists}
                  onClick={() => {
                    ws.addCoverage({ ticker: h.ticker, name: h.title, sector: "—", status: "screening", positionStatus: "none", addedAt: new Date().toISOString().slice(0, 10), dataBasis: "sec", cik: h.cik });
                    toast(`${h.ticker} added to coverage`, "pos");
                    setOpen(false);
                    router.push(`/company?t=${h.ticker}`);
                  }}
                >
                  {exists ? "Covered" : "Add"}
                </button>
              </div>
            );
          })}
          {q && !hits.length && <div className="text-sm text-muted py-3">No matches (SEC ticker list).</div>}
        </div>
        <div className="text-2xs text-subtle mt-2">Ticker list: https://www.sec.gov/files/company_tickers.json. Financials load server-side from SEC EDGAR XBRL with rate limiting.</div>
      </Modal>
    </div>
  );
}

export default function CoveragePage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CoverageInner />
    </Suspense>
  );
}
