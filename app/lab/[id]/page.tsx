"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, Sparkles } from "lucide-react";
import { useWorkbench } from "@/features/workbooks/useWorkbench";
import { GridViewer } from "@/features/workbooks/GridViewer";
import { AssumptionsTab, OutputsStrip } from "@/features/workbooks/AssumptionsTab";
import { ScenariosTab } from "@/features/workbooks/ScenariosTab";
import { SensitivityTab } from "@/features/workbooks/SensitivityTab";
import { DependencyTab } from "@/features/workbooks/DependencyTab";
import { ExportTab } from "@/features/workbooks/ExportTab";
import { CompatibilityReport } from "@/features/workbooks/CompatibilityReport";
import { fmtCell } from "@/features/workbooks/common";
import { Badge, Callout, Spinner, Tabs } from "@/components/ui";
import { useAnalystContext } from "@/lib/store/context";
import { useWorkspace } from "@/lib/store/workspace";
import { describeCell } from "@/lib/workbook-engine/analysis";

type TabId = "viewer" | "assumptions" | "scenarios" | "sensitivity" | "dependencies" | "export" | "report";

function Workbench() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const wb = useWorkbench(id);
  const [tab, setTab] = useState<TabId>((params.get("tab") as TabId) ?? "assumptions");
  const [sheet, setSheet] = useState<string>("");
  const [selected, setSelected] = useState<string | null>(null);
  const { setCtx, setInspector, setRight, askClaude } = useAnalystContext();
  const workbooks = useWorkspace((s) => s.workbooks);
  const tabParam = params.get("tab") as TabId | null;
  useEffect(() => {
    if (tabParam) setTab(tabParam);
  }, [tabParam]);

  useEffect(() => {
    if (!wb.session) return;
    const cell = params.get("cell");
    const initial = cell ?? wb.assumptions[0]?.key ?? null;
    if (initial) {
      setSelected(initial);
      setSheet(initial.slice(0, initial.lastIndexOf("!")));
      if (cell) setTab("viewer");
    } else setSheet(wb.session.engine.wb.sheets.find((s) => s.state === "visible")?.name ?? wb.session.engine.wb.sheets[0].name);
    const rec = workbooks.find((w) => w.id === id);
    if (rec) useWorkspace.getState().registerWorkbook({ ...rec, lastOpenedAt: new Date().toISOString() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wb.session, params]);

  useEffect(() => {
    if (wb.session) setCtx({ page: "lab-workbook", workbookId: id, workbookName: wb.session.name, selectedCell: selected ?? undefined, ticker: id.startsWith("wb-master") || id === "wb-healthcare" ? "SYN.MHP" : undefined });
  }, [wb.session, id, selected, setCtx]);

  const select = useCallback(
    (k: string) => {
      setSelected(k);
      const sh = k.slice(0, k.lastIndexOf("!"));
      setSheet(sh);
    },
    [],
  );

  // Inspector: selected cell details, precedents/dependents
  useEffect(() => {
    if (!wb.session || !selected) return;
    const e = wb.session.engine;
    const info = e.info(selected);
    const d = describeCell(e, selected);
    const prec = [...(e.precedents.get(selected) ?? [])];
    const dep = [...(e.dependents.get(selected) ?? [])];
    setInspector({
      title: selected,
      body: (
        <div className="space-y-3">
          <div>
            <div className="label">Cell</div>
            <div className="font-mono">{selected}</div>
            <div className="text-muted">{d.label}{d.period ? ` · ${d.period}` : ""}</div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="label">Current value</div>
              <div className="font-mono">{fmtCell(e, selected, info.value)}</div>
            </div>
            <div>
              <div className="label">Original (cached)</div>
              <div className="font-mono">{fmtCell(e, selected, info.cached)}</div>
            </div>
          </div>
          <div>
            <div className="label">Type</div>
            <div className="flex gap-1 flex-wrap">
              {info.isFormula ? <Badge>formula</Badge> : <Badge tone="chart">hardcoded</Badge>}
              {info.crossSheet && <Badge tone="pos">cross-sheet</Badge>}
              {info.isOverridden && <Badge tone="accent">analyst-modified</Badge>}
              {info.isStatic && <Badge tone="neg">unsupported — cached</Badge>}
            </div>
          </div>
          {info.formula && (
            <div>
              <div className="label">Formula</div>
              <div className="font-mono text-xs bg-bg border border-border rounded p-2 break-all">={info.formula}</div>
            </div>
          )}
          <div>
            <div className="label">Precedents ({prec.length})</div>
            {prec.slice(0, 20).map((p) => (
              <button key={p} className="block font-mono text-xs text-chart hover:underline" onClick={() => select(p)}>{p} <span className="text-subtle font-sans">{describeCell(e, p).label}</span></button>
            ))}
          </div>
          <div>
            <div className="label">Dependents ({dep.length})</div>
            {dep.slice(0, 20).map((p) => (
              <button key={p} className="block font-mono text-xs text-chart hover:underline" onClick={() => select(p)}>{p} <span className="text-subtle font-sans">{describeCell(e, p).label}</span></button>
            ))}
          </div>
          <button className="btn w-full justify-center" onClick={() => askClaude(`Explain the formula in ${selected} and how it affects the valuation.`)}>
            <Sparkles size={12} /> Explain with Claude
          </button>
        </div>
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, wb.rev, wb.session]);

  const editableKeys = useMemo(() => new Set(wb.assumptions.filter((a) => (wb.mapping ? a.confirmed : true)).map((a) => a.key)), [wb.assumptions, wb.mapping]);

  if (wb.error) return <div className="p-4"><Callout tone="neg" title="Could not open workbook">{wb.error}</Callout></div>;
  if (!wb.session) return <Spinner label="Parsing workbook and recalculating formulas…" />;
  const s = wb.session;
  const edits = Object.keys(wb.overrides).length;
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 pt-3 pb-2 flex items-center gap-3 flex-wrap">
        <Link href="/lab" className="btn-ghost px-1"><ChevronLeft size={14} /></Link>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold truncate">{s.name}</h1>
          <div className="text-xs text-muted flex items-center gap-2 flex-wrap">
            <span>{s.engine.wb.sheets.length} sheets · {s.engine.formulaCount.toLocaleString()} formulas</span>
            <span className="font-mono">recalc {wb.lastCalc?.durationMs.toFixed(1)} ms</span>
            {wb.lastCalc && wb.lastCalc.errors.filter((e) => e.code !== "#N/A").length > 0 && <Badge tone="neg">{wb.lastCalc.errors.length} formula errors</Badge>}
            {wb.lastCalc && wb.lastCalc.circular.length > 0 && <Badge tone="neg">circular references</Badge>}
            {s.engine.wb.report.supported ? <Badge tone="pos">recalculating</Badge> : <Badge tone="neg">blocking compatibility issue</Badge>}
            {edits > 0 ? <Badge tone="accent">{edits} analyst edit(s) · unsaved</Badge> : <Badge tone="muted">original model</Badge>}
            {id.startsWith("wb-") && !workbooks.find((w) => w.id === id && w.origin === "upload") && <Badge tone="warn">synthetic sample</Badge>}
          </div>
        </div>
      </div>
      <div className="px-4">
        <OutputsStrip wb={wb} />
      </div>
      <div className="px-4 mt-2">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "assumptions", label: "Assumptions" },
            { id: "viewer", label: "Workbook viewer" },
            { id: "scenarios", label: "Scenarios" },
            { id: "sensitivity", label: "Sensitivity" },
            { id: "dependencies", label: "Dependencies" },
            { id: "export", label: "History & export" },
            { id: "report", label: "Compatibility" },
          ]}
        />
      </div>
      <div className={tab === "viewer" ? "flex-1 min-h-[480px] mx-4 my-2 panel overflow-hidden" : "px-4 py-3"}>
        {tab === "viewer" && <GridViewer wb={wb} sheetName={sheet} onSheet={setSheet} selected={selected} onSelect={select} editableKeys={editableKeys} />}
        {tab === "assumptions" && <AssumptionsTab wb={wb} onSelectCell={(k) => { select(k); setRight(true, "inspector"); }} />}
        {tab === "scenarios" && <ScenariosTab wb={wb} />}
        {tab === "sensitivity" && <SensitivityTab wb={wb} />}
        {tab === "dependencies" && <DependencyTab wb={wb} selected={selected} onSelect={select} />}
        {tab === "export" && <ExportTab wb={wb} />}
        {tab === "report" && (
          <div className="panel p-3">
            <CompatibilityReport report={s.engine.wb.report} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function WorkbookPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Workbench />
    </Suspense>
  );
}
