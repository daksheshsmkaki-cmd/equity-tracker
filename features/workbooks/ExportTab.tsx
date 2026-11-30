"use client";
import { useState } from "react";
import { Download, FileSpreadsheet, RotateCcw } from "lucide-react";
import type { Workbench } from "./useWorkbench";
import { fmtCell } from "./common";
import { patchWorkbook, editsFromOverrides } from "@/lib/workbook-engine/export";
import { simulate } from "@/lib/workbook-engine/session";
import { describeCell } from "@/lib/workbook-engine/analysis";
import { downloadWorkbook, type ExportSheet } from "@/lib/export/xlsx";
import { useWorkspace } from "@/lib/store/workspace";
import { Badge, Callout, Panel, toast } from "@/components/ui";
import { download } from "@/lib/format";

export function ExportTab({ wb }: { wb: Workbench }) {
  const s = wb.session!;
  const ws = useWorkspace();
  const scenarios = ws.scenarios.filter((x) => x.workbookId === s.id);
  const [busy, setBusy] = useState(false);
  const edits = editsFromOverrides(wb.overrides);
  const issues = s.engine.wb.report.issues;
  const preservation = [
    "Original formulas, worksheet order and names, named ranges and cross-sheet links (only edited input cells change)",
    "Cell styles, number formats, column widths, merged cells and frozen panes (untouched package parts are copied as-is)",
    "Embedded charts, tables, drawings and other parts (copied as-is; charts refresh when Excel recalculates)",
    "Recalculation flag (fullCalcOnLoad) so Excel recalculates every formula on open",
  ];

  const exportModified = async (scenarioId?: string) => {
    setBusy(true);
    try {
      const sc = scenarioId ? scenarios.find((x) => x.id === scenarioId) : null;
      const theseEdits = sc ? Object.entries(sc.edits).map(([k, v]) => ({ sheet: k.slice(0, k.lastIndexOf("!")), addr: k.slice(k.lastIndexOf("!") + 1), value: v })) : edits;
      if (sc) {
        // compute with scenario edits for cached values
        const keys: string[] = [];
        s.engine.wb.sheets.forEach((sh) => sh.cells.forEach((c, a) => c.f && keys.push(`${sh.name}!${a}`)));
        const vals = simulate(s.engine, sc.edits, keys, { fromOriginal: true });
        const res = await patchWorkbook(s.bytes, s.engine.wb, theseEdits, { computed: (k) => vals[k] ?? null });
        download(`${s.name.replace(/\.xlsx$/i, "")}_${sc.name.replace(/[^\w-]+/g, "_")}.xlsx`, res.bytes as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        ws.saveScenario({ ...sc, exports: [...sc.exports, { at: new Date().toISOString(), kind: "modified_workbook" }] });
        toast(`Exported ${res.editedCells.length} edited input(s); ${res.updatedCachedValues} cached formula values refreshed`, "pos");
        res.warnings.forEach((w) => toast(w, "neg"));
      } else {
        const res = await patchWorkbook(s.bytes, s.engine.wb, theseEdits, { computed: (k) => s.engine.get(k) });
        download(`${s.name.replace(/\.xlsx$/i, "")}_modified.xlsx`, res.bytes as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        toast(`Exported ${res.editedCells.length} edited input(s); formulas preserved`, "pos");
        res.warnings.forEach((w) => toast(w, "neg"));
      }
    } catch (e) {
      toast(`Export failed: ${e instanceof Error ? e.message : e}`, "neg");
    } finally {
      setBusy(false);
    }
  };

  const exportScenarioWorkbook = async () => {
    setBusy(true);
    try {
      const outKeys = s.headline.map((h) => h.key);
      const list = [{ name: "Original model", edits: {} as Record<string, number> }, ...(edits.length ? [{ name: "Current (unsaved)", edits: Object.fromEntries(edits.map((e) => [`${e.sheet}!${e.addr}`, e.value as number])) }] : []), ...scenarios.map((x) => ({ name: x.name, edits: x.edits }))];
      const results = list.map((sc) => ({ ...sc, out: simulate(s.engine, sc.edits, outKeys, { fromOriginal: true }) }));
      const allKeys = [...new Set(list.flatMap((x) => Object.keys(x.edits)))];
      const mapped = wb.assumptions;
      const sheets: ExportSheet[] = [
        {
          name: "Assumptions",
          title: `Mapped assumptions — ${s.name}`,
          subtitle: "Blue = input values. Cell references point to the original workbook.",
          columns: [{ header: "Assumption" }, { header: "Period", format: "text" }, { header: "Workbook cell", format: "text" }, { header: "Original", format: "num" }, ...list.slice(1).map((x) => ({ header: x.name, format: "num" as const, projected: true }))],
          rows: [...new Set([...mapped.map((a) => a.key), ...allKeys])].map((k) => {
            const d = describeCell(s.engine, k);
            return [d.label, d.period ?? "", k, s.engine.info(k).cached as number, ...list.slice(1).map((x) => x.edits[k] ?? null)];
          }),
          inputCells: [],
          source: `${s.name} (original, sha256 ${s.sha256.slice(0, 12)}…)`,
        },
        {
          name: "Scenario Outputs",
          title: "Scenario comparison — recalculated outputs",
          columns: [{ header: "Output" }, { header: "Cell", format: "text" }, ...results.map((r) => ({ header: r.name, format: "num" as const }))],
          rows: outKeys.map((k) => [describeCell(s.engine, k).label, k, ...results.map((r) => (typeof r.out[k] === "number" ? (r.out[k] as number) : null))]),
          source: "Equity Tracker workbook engine (full recalculation of the original formulas per scenario)",
          notes: ["Values are calculated outputs, not hardcoded inputs.", `Generated ${new Date().toISOString()}`],
        },
        {
          name: "Change vs Original",
          title: "Change versus original model",
          columns: [{ header: "Output" }, ...results.slice(1).map((r) => ({ header: `${r.name} Δ%`, format: "pct" as const }))],
          rows: outKeys.map((k, i) => [describeCell(s.engine, k).label, ...results.slice(1).map((_, j) => ({ formula: `IFERROR('Scenario Outputs'!${String.fromCharCode(68 + j)}${6 + i}/'Scenario Outputs'!C${6 + i}-1,"")`, format: "pct" as const }))]),
          source: "Formulas reference the Scenario Outputs sheet",
        },
        {
          name: "Sources",
          title: "Sources and methodology",
          columns: [{ header: "Item" }, { header: "Detail", format: "text", width: 90 }],
          rows: [
            ["Original workbook", s.name],
            ["Compatibility issues", issues.map((i) => i.message).join(" | ") || "None detected"],
            ["Calculation engine", "Equity Tracker formula engine (tested function set; see docs/EXCEL_COMPATIBILITY.md)"],
            ["Scenario reasoning", scenarios.map((x) => `${x.name}: ${x.reasoning || "—"}${x.claudeSuggestion ? ` [${x.claudeSuggestion}]` : ""}`).join(" | ") || "—"],
          ],
          source: "Equity Tracker",
        },
      ];
      await downloadWorkbook(`${s.name.replace(/\.xlsx$/i, "")}_Scenario_Analysis`, sheets);
      toast("Scenario analysis workbook exported", "pos");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid xl:grid-cols-2 gap-3">
      <Panel title="Excel export">
        <div className="p-3 space-y-3">
          <div className="border border-border rounded p-3 space-y-2">
            <div className="flex items-center gap-2 font-medium">
              <FileSpreadsheet size={14} /> 1. Modified original workbook
            </div>
            <div className="text-sm text-muted">Applies the {edits.length} current input edit(s) directly inside a copy of the original XLSX package. Formulas are never replaced by values.</div>
            <ul className="text-xs text-muted list-disc pl-4 space-y-0.5">{preservation.map((p) => <li key={p}>{p}</li>)}</ul>
            {issues.some((i) => i.severity !== "info") && <Callout tone="warn" title="Preservation warnings">{issues.filter((i) => i.severity !== "info").map((i) => i.message).join(" ")}</Callout>}
            <button className="btn-primary" disabled={busy} onClick={() => exportModified()}>
              <Download size={12} /> Export modified workbook ({edits.length} edits)
            </button>
          </div>
          <div className="border border-border rounded p-3 space-y-2">
            <div className="flex items-center gap-2 font-medium">
              <FileSpreadsheet size={14} /> 2. Scenario analysis workbook
            </div>
            <div className="text-sm text-muted">New workbook with mapped assumptions, scenario outputs, change-vs-original formulas and sources.</div>
            <button className="btn" disabled={busy} onClick={exportScenarioWorkbook}>
              <Download size={12} /> Export scenario workbook
            </button>
          </div>
          <div className="text-2xs text-subtle">The uploaded original is stored unchanged (sha256 {s.sha256.slice(0, 16)}…). Each export is a new file.</div>
        </div>
      </Panel>
      <Panel title={`Model revision history (${scenarios.length})`}>
        <div className="divide-y divide-border max-h-[600px] overflow-auto">
          {scenarios.map((sc) => (
            <div key={sc.id} className="p-3 space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">{sc.name}</span>
                <Badge tone={sc.status === "approved" ? "pos" : sc.status === "rejected" ? "neg" : "neutral"}>{sc.status}</Badge>
                {sc.claudeSuggestion && <Badge tone="accent">{sc.claudeSuggestion}</Badge>}
                <span className="text-2xs text-subtle ml-auto">{new Date(sc.calculatedAt).toLocaleString()}</span>
              </div>
              <div className="text-xs text-muted">Workbook {s.name} · {Object.keys(sc.edits).length} edited cell(s)</div>
              <table className="tbl text-2xs">
                <tbody>
                  {Object.entries(sc.edits).slice(0, 6).map(([k, v]) => (
                    <tr key={k}>
                      <td className="font-mono">{k}</td>
                      <td className="td-num">{fmtCell(s.engine, k, s.engine.info(k).cached)}</td>
                      <td className="td-num text-accent">{fmtCell(s.engine, k, v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {Object.keys(sc.edits).length > 6 && <div className="text-2xs text-subtle">+{Object.keys(sc.edits).length - 6} more</div>}
              <div className="text-xs">
                {Object.entries(sc.outputs).map(([k, v]) => (
                  <span key={k} className="mr-3 font-mono">{describeCell(s.engine, k).label}: {fmtCell(s.engine, k, v)}</span>
                ))}
              </div>
              {sc.reasoning && <div className="text-xs text-muted whitespace-pre-wrap">Reasoning: {sc.reasoning}</div>}
              <div className="text-2xs text-subtle">Exports: {sc.exports.length ? sc.exports.map((e) => `${e.kind} ${new Date(e.at).toLocaleString()}`).join(", ") : "none"}</div>
              <div className="flex gap-1 pt-1 flex-wrap">
                <button className="btn" onClick={() => { wb.setMany(sc.edits, true); toast(`Restored “${sc.name}” into the workbook view`, "pos"); }}>
                  <RotateCcw size={11} /> Restore
                </button>
                {sc.status !== "approved" && <button className="btn" onClick={() => ws.saveScenario({ ...sc, status: "approved" })}>Approve</button>}
                {sc.status !== "rejected" && <button className="btn" onClick={() => ws.saveScenario({ ...sc, status: "rejected" })}>Reject</button>}
                <button className="btn" disabled={busy} onClick={() => exportModified(sc.id)}>
                  <Download size={11} /> Export as workbook
                </button>
              </div>
            </div>
          ))}
          {!scenarios.length && <div className="p-4 text-sm text-muted">No saved scenarios yet. Save one from the Assumptions tab or approve a Claude proposal.</div>}
        </div>
      </Panel>
    </div>
  );
}
