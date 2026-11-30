"use client";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { Workbench } from "./useWorkbench";
import { fmtAssumption, fmtCell } from "./common";
import { simulate } from "@/lib/workbook-engine/session";
import { sensitivityGrid, steps } from "@/lib/financial-engine";
import { describeCell } from "@/lib/workbook-engine/analysis";
import { Callout, cx, Field, Panel, Seg } from "@/components/ui";
import { downloadWorkbook } from "@/lib/export/xlsx";

export function SensitivityTab({ wb }: { wb: Workbench }) {
  const s = wb.session!;
  const inputs = wb.assumptions.filter((a) => a.valueType !== "integer");
  const outputs = [...s.headline.map((h) => ({ key: h.key, label: h.label })), ...s.series.filter((x) => x.category !== "margin").map((x) => ({ key: x.points.filter((p) => p.projected).at(-1)?.key ?? x.points.at(-1)!.key, label: `${x.label} (${x.points.filter((p) => p.projected).at(-1)?.period ?? ""})` }))];
  const def = (re: RegExp) => inputs.find((a) => re.test(a.category))?.key ?? inputs[0]?.key;
  const [mode, setMode] = useState<"two" | "one">("two");
  const [rowKey, setRowKey] = useState(def(/wacc/));
  const [colKey, setColKey] = useState(def(/terminal_growth|exit_multiple/) ?? inputs[1]?.key);
  const [outKey, setOutKey] = useState(outputs[0]?.key);
  const [count, setCount] = useState(5);
  const rowA = inputs.find((a) => a.key === rowKey);
  const colA = inputs.find((a) => a.key === colKey);
  const defaultStep = (a?: (typeof inputs)[number]) => (!a ? 0 : a.valueType === "percent" ? 0.005 : a.valueType === "multiple" ? 1 : Math.abs(a.original) * 0.05 || 1);
  const [rowStep, setRowStep] = useState<number | null>(null);
  const [colStep, setColStep] = useState<number | null>(null);
  const rs = rowStep ?? defaultStep(rowA);
  const cs = colStep ?? defaultStep(colA);

  const grid = useMemo(() => {
    if (!rowA || !outKey) return null;
    const rowCenter = (wb.overrides[rowA.key] as number) ?? rowA.original;
    const rowVals = steps(rowCenter, rs, count);
    if (mode === "one" || !colA) {
      return sensitivityGrid(rowVals, [0], (r) => {
        const v = simulate(s.engine, { [rowA.key]: r }, [outKey])[outKey];
        return typeof v === "number" ? v : null;
      }, { row: rowCenter, col: 0 });
    }
    const colCenter = (wb.overrides[colA.key] as number) ?? colA.original;
    const colVals = steps(colCenter, cs, count);
    return sensitivityGrid(rowVals, colVals, (r, c) => {
      const v = simulate(s.engine, { [rowA.key]: r, [colA.key]: c }, [outKey])[outKey];
      return typeof v === "number" ? v : null;
    }, { row: rowCenter, col: colCenter });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowA, colA, outKey, rs, cs, count, mode, s, wb.rev]);

  const flat = grid?.cells.flat().filter((x): x is number => x !== null) ?? [];
  const min = Math.min(...flat);
  const max = Math.max(...flat);
  const heat = (v: number | null) => {
    if (v === null || !grid?.base) return undefined;
    const t = v >= grid.base ? (v - grid.base) / (max - grid.base || 1) : -(grid.base - v) / (grid.base - min || 1);
    return t >= 0 ? `rgb(var(--pos) / ${0.08 + 0.35 * t})` : `rgb(var(--neg) / ${0.08 + 0.35 * -t})`;
  };
  const outLabel = outputs.find((o) => o.key === outKey)?.label ?? outKey;

  const exportXlsx = () => {
    if (!grid || !rowA) return;
    const headers = mode === "two" && colA ? [`${rowA.label} \\ ${colA.label}`, ...grid.colValues.map((c) => fmtAssumption(c, colA))] : [rowA.label, outLabel];
    downloadWorkbook(`Sensitivity_${s.name.replace(/\.xlsx$/, "")}`, [
      {
        name: "Sensitivity",
        title: `Sensitivity of ${outLabel}`,
        subtitle: `Calculated scenario grid: each cell is a full recalculation of ${s.name} (not an Excel What-If data table).`,
        columns: headers.map((h, i) => ({ header: h, format: i === 0 ? "text" : "num" })),
        rows: grid.rowValues.map((r, i) => [fmtAssumption(r, rowA), ...grid.cells[i]]),
        source: `${s.name} recalculated by Equity Tracker; inputs ${rowA.key}${colA && mode === "two" ? `, ${colA.key}` : ""}; output ${outKey}`,
      },
    ]);
  };

  if (!inputs.length) return <Callout>No numeric assumptions are mapped. Confirm inputs in the Assumptions tab.</Callout>;
  return (
    <div className="space-y-3">
      <Panel title="Sensitivity analysis" actions={<button className="btn" onClick={exportXlsx}><Download size={12} /> Export XLSX</button>}>
        <div className="p-3 grid md:grid-cols-6 gap-3 border-b border-border items-end">
          <Field label="Mode">
            <Seg value={mode} onChange={setMode} options={[{ id: "two", label: "Two-variable" }, { id: "one", label: "One-variable" }]} />
          </Field>
          <Field label="Rows (input)">
            <select className="input" value={rowKey} onChange={(e) => { setRowKey(e.target.value); setRowStep(null); }}>{inputs.map((a) => <option key={a.key} value={a.key}>{a.label}{a.period ? ` ${a.period}` : ""}</option>)}</select>
          </Field>
          <Field label="Row step">
            <input className="input font-mono" type="number" step="any" value={rs} onChange={(e) => setRowStep(+e.target.value)} />
          </Field>
          {mode === "two" && (
            <>
              <Field label="Columns (input)">
                <select className="input" value={colKey} onChange={(e) => { setColKey(e.target.value); setColStep(null); }}>{inputs.map((a) => <option key={a.key} value={a.key}>{a.label}{a.period ? ` ${a.period}` : ""}</option>)}</select>
              </Field>
              <Field label="Column step">
                <input className="input font-mono" type="number" step="any" value={cs} onChange={(e) => setColStep(+e.target.value)} />
              </Field>
            </>
          )}
          <Field label="Output">
            <select className="input" value={outKey} onChange={(e) => setOutKey(e.target.value)}>{outputs.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
          </Field>
          <Field label="Grid size">
            <select className="input" value={count} onChange={(e) => setCount(+e.target.value)}>{[3, 5, 7, 9].map((n) => <option key={n} value={n}>{n} × {n}</option>)}</select>
          </Field>
        </div>
        {grid && rowA && (
          <div className="p-3 overflow-auto">
            <table className="tbl w-auto">
              <thead>
                <tr>
                  <th className="text-right">{rowA.label}{mode === "two" && colA ? ` ↓ / ${colA.label} →` : ""}</th>
                  {mode === "two" && colA ? grid.colValues.map((c, j) => <th key={j} className={cx("text-right", j === grid.baseCol && "text-accent")}>{fmtAssumption(c, colA)}</th>) : <th className="text-right">{outLabel}</th>}
                  {mode === "one" && <th className="text-right">Δ vs base</th>}
                </tr>
              </thead>
              <tbody>
                {grid.rowValues.map((r, i) => (
                  <tr key={i}>
                    <td className={cx("td-num font-semibold", i === grid.baseRow && "text-accent")}>{fmtAssumption(r, rowA)}</td>
                    {grid.cells[i].map((v, j) => (
                      <td key={j} className={cx("td-num", i === grid.baseRow && j === grid.baseCol && "outline outline-1 outline-accent -outline-offset-1 font-semibold")} style={{ background: heat(v) }} title={v !== null && grid.base ? `Δ vs base ${(v - grid.base).toFixed(2)}` : undefined}>
                        {fmtCell(s.engine, outKey, v)}
                      </td>
                    ))}
                    {mode === "one" && <td className="td-num text-muted">{grid.cells[i][0] !== null && grid.base !== null ? (grid.cells[i][0]! - grid.base).toFixed(2) : "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-2xs text-subtle mt-2">
              Base case (outlined) = current scenario inputs. {grid.rowValues.length * grid.colValues.length} full workbook recalculations. This is a calculated scenario grid — not a native Excel What-If data table; native data tables in uploaded workbooks are shown with cached values only.
              {s.engine.wb.sheets.some((x) => /sensitiv/i.test(x.name)) && " The workbook also contains its own formula-driven sensitivity sheet."}
            </div>
            <div className="text-2xs text-subtle">Output: {describeCell(s.engine, outKey).label} ({outKey}).</div>
          </div>
        )}
      </Panel>
    </div>
  );
}
