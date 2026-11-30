"use client";
import { asset } from "@/lib/site";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Trash2, Upload } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Badge, Callout, Panel, Spinner, toast } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { SAMPLE_WORKBOOKS } from "@/lib/store/seed";
import { deleteStoredWorkbook, openSession, storeUpload, type WorkbookSession } from "@/lib/workbook-engine/session";
import { CompatibilityReport } from "@/features/workbooks/CompatibilityReport";
import { WorkbookReadError } from "@/lib/workbook-engine/reader";

const DESCRIPTIONS: Record<string, string> = {
  "wb-master": "16-sheet three-statement model, DCF, comps, scenarios and sensitivity for a fictional healthcare services company.",
  "wb-healthcare": "Facilities × visits × reimbursement operating build through EBITDA, FCF and DCF.",
  "wb-dcf": "Standalone unlevered DCF with named ranges and an NPV() cross-check.",
  "wb-3s": "Linked IS / CF / BS with a balance check.",
  "wb-comps": "Trading comps with AVERAGEIF / MEDIAN / SUMPRODUCT / SUMIFS statistics.",
  "wb-scen": "Three parallel cases with INDEX / CHOOSE selectors and IRR.",
};

function LabInner() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const setCtx = useAnalystContext((s) => s.setCtx);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<WorkbookSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  useEffect(() => setCtx({ page: "lab", workbookId: undefined, workbookName: undefined, selectedCell: undefined }), [setCtx]);
  useEffect(() => {
    if (params.get("upload") === "1") setTimeout(() => fileRef.current?.click(), 300);
  }, [params]);

  async function handle(file: File) {
    setBusy(true);
    setError(null);
    setPreview(null);
    try {
      const rec = await storeUpload(file);
      const session = await openSession(rec.id, rec.bytes, rec.name);
      ws.registerWorkbook({ id: rec.id, name: rec.name, origin: "upload", size: rec.size, sha256: rec.sha256, uploadedAt: rec.uploadedAt });
      setPreview(session);
      toast(`Inspected ${rec.name}`, "pos");
    } catch (e) {
      setError(e instanceof WorkbookReadError ? e.message : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!hydrated) return <Spinner label="Loading…" />;
  return (
    <div className="pb-6">
      <PageHeader title="Model Laboratory" sub="Upload an Excel model, inspect its formulas, map assumptions, run scenarios on the real formulas and export the edited workbook." />
      <div className="px-4 space-y-3">
        <div
          className={`panel border-dashed p-5 flex items-center gap-4 ${drag ? "border-accent bg-accent/5" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files[0];
            if (f) handle(f);
          }}
        >
          <Upload size={20} className="text-muted" />
          <div className="flex-1">
            <div className="text-md">Upload workbook (.xlsx, max 25 MB)</div>
            <div className="text-xs text-muted">Parsed in your browser. The original file is stored unchanged in this browser (IndexedDB) and is not sent to Claude unless you enable workbook sharing. Macros are never executed.</div>
          </div>
          <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && handle(e.target.files[0])} aria-label="Upload workbook" />
          <button className="btn-primary" onClick={() => fileRef.current?.click()} disabled={busy}>
            {busy ? "Inspecting…" : "Choose file"}
          </button>
        </div>
        {error && <Callout tone="neg" title="Workbook could not be opened">{error}</Callout>}
        {preview && (
          <Panel title={<span>Compatibility report · {preview.name}</span>} actions={<button className="btn-primary" onClick={() => router.push(`/lab/model?id=${preview.id}`)}>Open in Model Laboratory</button>}>
            <div className="p-3 space-y-2">
              <CompatibilityReport report={preview.engine.wb.report} />
              <div className="text-xs text-muted">
                Detected {preview.assumptions.filter((a) => !a.isHistorical && a.confidence >= 0.5).length} likely inputs ({preview.assumptions.filter((a) => a.isHistorical).length} historical values protected) and {preview.headline.length} headline output(s). Confirm the mapping in the Assumptions tab before editing.
              </div>
            </div>
          </Panel>
        )}
        <div className="grid lg:grid-cols-2 gap-3">
          <Panel title="Sample models (fictional companies, synthetic data)">
            <div className="divide-y divide-border">
              {SAMPLE_WORKBOOKS.map((w) => (
                <div key={w.id} className="flex items-center gap-3 px-3 py-2">
                  <FileSpreadsheet size={14} className="text-pos shrink-0" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/lab/model?id=${w.id}`} className="text-sm hover:text-chart">{w.name}</Link>
                    <div className="text-xs text-muted truncate">{DESCRIPTIONS[w.id]}</div>
                  </div>
                  <a className="btn-ghost" href={asset(`/sample-models/${w.name}`)} download title="Download original">.xlsx</a>
                  <Link href={`/lab/model?id=${w.id}`} className="btn">Open</Link>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title={`Uploaded workbooks (${ws.workbooks.length})`}>
            <div className="divide-y divide-border">
              {ws.workbooks.map((w) => (
                <div key={w.id} className="flex items-center gap-3 px-3 py-2">
                  <FileSpreadsheet size={14} className="text-chart shrink-0" />
                  <div className="min-w-0 flex-1">
                    <Link href={`/lab/model?id=${w.id}`} className="text-sm hover:text-chart truncate block">{w.name}</Link>
                    <div className="text-2xs text-subtle font-mono">{(w.size / 1024).toFixed(0)} KB · sha256 {w.sha256.slice(0, 10)}… · {new Date(w.uploadedAt).toLocaleString()}</div>
                  </div>
                  <Badge tone="muted">private · this browser</Badge>
                  <button
                    className="btn-ghost"
                    onClick={async () => {
                      if (!confirm(`Delete ${w.name} and its scenarios from this browser?`)) return;
                      await deleteStoredWorkbook(w.id);
                      ws.removeWorkbook(w.id);
                    }}
                    aria-label="Delete"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              {!ws.workbooks.length && <div className="p-4 text-sm text-muted">No uploads yet.</div>}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export default function LabPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <LabInner />
    </Suspense>
  );
}
