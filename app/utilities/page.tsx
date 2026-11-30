"use client";
import { useEffect, useMemo, useState } from "react";
import { Copy, Download, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell/AppShell";
import { Callout, Field, Panel, Seg, toast } from "@/components/ui";
import * as fe from "@/lib/financial-engine";
import { copyText, download, fmtNum, fmtPct, fmtUsd, fmtX, toCsv, toTsv } from "@/lib/format";
import { downloadWorkbook, type ExportSheet } from "@/lib/export/xlsx";
import { parsePasted } from "@/features/charts/ChartBuilder";
import { useAnalystContext } from "@/lib/store/context";

type Calc = "cagr" | "change" | "margin" | "bridge" | "returns" | "multiple" | "pv" | "wacc";

function Num({ label, v, set, hint }: { label: string; v: number; set: (n: number) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <input className="input font-mono" type="number" step="any" value={Number.isFinite(v) ? v : ""} onChange={(e) => set(e.target.value === "" ? NaN : +e.target.value)} />
    </Field>
  );
}

function Out({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between border-b border-border/50 py-1 text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

function Calculator() {
  const [c, setC] = useState<Calc>("cagr");
  const [s, setS] = useState({ a: 100, b: 161.05, n: 5, rev: 1000, num: 180, ev: 5000, cash: 300, debt: 1500, minority: 0, shares: 85, entry: 40, exit: 58, div: 1.2, days: 365, mult: 9.5, metric: 520, cf: 100, r: 0.09, t: 3, eqv: 6000, debtv: 1500, rf: 0.042, beta: 1.1, erp: 0.05, kd: 0.065, tax: 0.24 });
  const set = (k: keyof typeof s) => (n: number) => setS({ ...s, [k]: n });
  return (
    <Panel title="Financial calculator" actions={<select className="input h-6" value={c} onChange={(e) => setC(e.target.value as Calc)} aria-label="Calculator">{[["cagr", "CAGR"], ["change", "Growth / % / bps change"], ["margin", "Margin"], ["bridge", "EV ↔ equity bridge & implied price"], ["returns", "Expected / annualised return"], ["multiple", "Valuation multiple"], ["pv", "Present value"], ["wacc", "WACC (CAPM)"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}>
      <div className="p-3 grid md:grid-cols-2 gap-4">
        <div className="grid grid-cols-2 gap-2 content-start">
          {c === "cagr" && <><Num label="Start value" v={s.a} set={set("a")} /><Num label="End value" v={s.b} set={set("b")} /><Num label="Years" v={s.n} set={set("n")} /></>}
          {c === "change" && <><Num label="From" v={s.a} set={set("a")} hint="levels or rates (decimal)" /><Num label="To" v={s.b} set={set("b")} /></>}
          {c === "margin" && <><Num label="Numerator (e.g. EBITDA)" v={s.num} set={set("num")} /><Num label="Revenue" v={s.rev} set={set("rev")} /></>}
          {c === "bridge" && <><Num label="Enterprise value" v={s.ev} set={set("ev")} /><Num label="Cash" v={s.cash} set={set("cash")} /><Num label="Total debt" v={s.debt} set={set("debt")} /><Num label="Minority interest" v={s.minority} set={set("minority")} /><Num label="Diluted shares" v={s.shares} set={set("shares")} /></>}
          {c === "returns" && <><Num label="Entry price" v={s.entry} set={set("entry")} /><Num label="Exit / target price" v={s.exit} set={set("exit")} /><Num label="Dividends per share" v={s.div} set={set("div")} /><Num label="Holding days" v={s.days} set={set("days")} /></>}
          {c === "multiple" && <><Num label="Numerator (EV or price)" v={s.ev} set={set("ev")} /><Num label="Denominator (EBITDA, EPS…)" v={s.metric} set={set("metric")} /><Num label="Apply multiple" v={s.mult} set={set("mult")} /></>}
          {c === "pv" && <><Num label="Cash flow" v={s.cf} set={set("cf")} /><Num label="Discount rate" v={s.r} set={set("r")} /><Num label="Periods" v={s.t} set={set("t")} /></>}
          {c === "wacc" && <><Num label="Equity value" v={s.eqv} set={set("eqv")} /><Num label="Debt value" v={s.debtv} set={set("debtv")} /><Num label="Risk-free rate" v={s.rf} set={set("rf")} /><Num label="Beta" v={s.beta} set={set("beta")} /><Num label="Equity risk premium" v={s.erp} set={set("erp")} /><Num label="Pre-tax cost of debt" v={s.kd} set={set("kd")} /><Num label="Tax rate" v={s.tax} set={set("tax")} /></>}
        </div>
        <div>
          {c === "cagr" && <Out label="CAGR" value={fmtPct(fe.cagr(s.a, s.b, s.n), 2)} />}
          {c === "change" && <><Out label="% change" value={fmtPct(fe.pctChange(s.a, s.b), 2)} /><Out label="Growth (x/y − 1)" value={fmtPct(fe.growth(s.b, s.a), 2)} /><Out label="Change in bps (rates)" value={`${fmtNum(fe.bpsChange(s.a, s.b), 0)} bps`} /></>}
          {c === "margin" && <Out label="Margin" value={fmtPct(fe.margin(s.num, s.rev), 2)} />}
          {c === "bridge" && (() => { const b = fe.enterpriseToEquity({ enterpriseValue: s.ev, cash: s.cash, totalDebt: s.debt, minorityInterest: s.minority, dilutedShares: s.shares }); return <><Out label="Net debt (incl. minorities)" value={fmtNum(b.netDebt)} /><Out label="Equity value" value={fmtNum(b.equityValue)} /><Out label="Implied share price" value={fmtUsd(b.perShare)} /></>; })()}
          {c === "returns" && <><Out label="Price return" value={fmtPct(fe.priceReturn(s.entry, s.exit), 2)} /><Out label="Total return (dividends not reinvested)" value={fmtPct(fe.totalReturn(s.entry, s.exit, s.div), 2)} /><Out label="Annualised total return" value={fmtPct(fe.annualizedReturn(fe.totalReturn(s.entry, s.exit, s.div), s.days), 2)} /></>}
          {c === "multiple" && <><Out label="Multiple" value={fmtX(fe.multiple(s.ev, s.metric), 2)} /><Out label="Value at applied multiple" value={fmtNum(s.mult * s.metric)} /></>}
          {c === "pv" && <Out label="Present value" value={fmtNum(fe.presentValue(s.cf, s.r, s.t), 2)} />}
          {c === "wacc" && (() => { const ke = fe.capm(s.rf, s.beta, s.erp); return <><Out label="Cost of equity (CAPM)" value={fmtPct(ke, 2)} /><Out label="After-tax cost of debt" value={fmtPct(s.kd * (1 - s.tax), 2)} /><Out label="WACC" value={fmtPct(fe.wacc({ equityValue: s.eqv, debtValue: s.debtv, costOfEquity: ke, preTaxCostOfDebt: s.kd, taxRate: s.tax }), 2)} /></>; })()}
          <div className="text-2xs text-subtle mt-2">Deterministic functions from lib/financial-engine (unit-tested). Rates as decimals.</div>
        </div>
      </div>
    </Panel>
  );
}

interface Table {
  header: string[];
  rows: (string | number | null)[][];
}

function Transformer() {
  const [raw, setRaw] = useState("Metric\t2022\t2023\t2024\nRevenue\t60,233\t64,968\t70,603\nEBITDA\t13,288\t12,721\t13,896\nNet income\t5,643\t5,242\t—");
  const [ops, setOps] = useState<string[]>([]);
  const [unit, setUnit] = useState<"none" | "k" | "m" | "b">("none");
  const [saved, setSaved] = useState<{ name: string; t: Table }[]>([]);
  const parsed = useMemo(() => parsePasted(raw), [raw]);
  const base: Table | null = parsed ? { header: ["Series", ...parsed.categories.map((h) => h.replace(/\s+/g, " ").trim())], rows: parsed.series.map((s) => [s.name.trim(), ...s.values]) } : null;
  const out = useMemo(() => {
    if (!base) return null;
    let t: Table = { header: [...base.header], rows: base.rows.map((r) => [...r]) };
    const scale = unit === "k" ? 1 / 1000 : unit === "m" ? 1 / 1e6 : unit === "b" ? 1 / 1e9 : 1;
    if (scale !== 1) t.rows = t.rows.map((r) => [r[0], ...r.slice(1).map((v) => (typeof v === "number" ? v * scale : v))]);
    for (const op of ops) {
      if (op === "transpose") t = { header: ["Series", ...t.rows.map((r) => String(r[0]))], rows: t.header.slice(1).map((h, i) => [h, ...t.rows.map((r) => r[i + 1])]) };
      if (op === "growth") t.rows = [...t.rows, ...t.rows.map((r) => [`${r[0]} growth`, null, ...r.slice(2).map((v, i) => { const p = r[i + 1]; return typeof v === "number" && typeof p === "number" && p !== 0 ? v / p - 1 : null; })])];
      if (op === "margin") { const den = t.rows[0]; t.rows = [...t.rows, ...t.rows.slice(1).map((r) => [`${r[0]} / ${den[0]}`, ...r.slice(1).map((v, i) => { const d = den[i + 1]; return typeof v === "number" && typeof d === "number" && d !== 0 ? v / d : null; })])]; }
      if (op === "index") t.rows = t.rows.map((r) => { const b = r.slice(1).find((x) => typeof x === "number") as number | undefined; return [`${r[0]} (index)`, ...r.slice(1).map((v) => (typeof v === "number" && b ? (v / b) * 100 : null))]; });
      if (op === "dates") t.header = t.header.map((h, i) => { if (i === 0) return h; const d = new Date(h); return /^\d{4}$/.test(h) ? `FY${h}` : isNaN(d.getTime()) ? h : d.toISOString().slice(0, 10); });
    }
    return t;
  }, [base, ops, unit]);
  const missing = out ? out.rows.reduce((n, r) => n + r.slice(1).filter((v) => v === null).length, 0) : 0;
  const toggle = (o: string) => setOps((x) => (x.includes(o) ? x.filter((y) => y !== o) : [...x, o]));
  const fmt = (v: string | number | null) => (v === null ? "—" : typeof v === "number" ? (Math.abs(v) < 5 && !Number.isInteger(v) ? v.toFixed(4) : v.toLocaleString(undefined, { maximumFractionDigits: 2 })) : v);
  return (
    <Panel title="Data transformation">
      <div className="p-3 grid xl:grid-cols-2 gap-3">
        <div className="space-y-2">
          <Field label="Paste from Excel (first row = headers)"><textarea className="input h-40 py-1 font-mono text-2xs" value={raw} onChange={(e) => setRaw(e.target.value)} /></Field>
          <div className="flex flex-wrap gap-2 text-xs">
            {[["dates", "Standardise period labels"], ["transpose", "Transpose"], ["growth", "Add growth rows"], ["margin", "Add % of first row"], ["index", "Index to 100"]].map(([k, l]) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={ops.includes(k)} onChange={() => toggle(k)} />{l}</label>)}
          </div>
          <div className="flex items-center gap-2 text-xs">Convert units: <Seg size="xs" value={unit} onChange={setUnit} options={[{ id: "none", label: "as is" }, { id: "k", label: "÷1,000" }, { id: "m", label: "÷1,000,000" }, { id: "b", label: "÷1e9" }]} /></div>
          {missing > 0 && <Callout tone="warn">{missing} missing value(s) detected — kept blank, not zero.</Callout>}
        </div>
        <div>
          {out ? (
            <>
              <div className="overflow-auto max-h-64 border border-border rounded">
                <table className="tbl">
                  <thead><tr>{out.header.map((h, i) => <th key={i} className={i ? "text-right" : ""}>{h}</th>)}</tr></thead>
                  <tbody>{out.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j ? "td-num" : ""}>{fmt(v)}</td>)}</tr>)}</tbody>
                </table>
              </div>
              <div className="flex gap-1 mt-2 flex-wrap">
                <button className="btn" onClick={async () => toast((await copyText(toTsv(out.header, out.rows))) ? "Copied (TSV)" : "Clipboard unavailable")}><Copy size={12} /> Copy</button>
                <button className="btn" onClick={() => download("transformed.csv", toCsv(out.header, out.rows), "text/csv")}>CSV</button>
                <button className="btn" onClick={() => downloadWorkbook("transformed", [{ name: "Data", title: "Transformed dataset", columns: out.header.map((h, i) => ({ header: h, format: i ? "num" : "text" })), rows: out.rows, source: "Analyst-pasted data transformed in Equity Tracker" }])}><Download size={12} /> XLSX</button>
                <button className="btn" onClick={() => { const name = prompt("Dataset name", `Dataset ${saved.length + 1}`); if (name) setSaved((x) => [...x, { name, t: out }]); }}><Plus size={12} /> Add to combined export</button>
              </div>
              {saved.length > 0 && (
                <div className="mt-2 text-xs">
                  Combined workbook: {saved.map((d) => d.name).join(", ")}
                  <button className="btn ml-2" onClick={() => downloadWorkbook("combined_datasets", saved.map((d): ExportSheet => ({ name: d.name, title: d.name, columns: d.t.header.map((h, i) => ({ header: h, format: i ? "num" : "text" })), rows: d.t.rows, source: "Equity Tracker data transformer" })))}><Download size={12} /> Export {saved.length} sheets</button>
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-muted">Paste at least a header row and one data row.</div>
          )}
        </div>
      </div>
    </Panel>
  );
}

export default function UtilitiesPage() {
  const setCtx = useAnalystContext((s) => s.setCtx);
  useEffect(() => setCtx({ page: "utilities" }), [setCtx]);
  return (
    <div className="pb-6">
      <PageHeader title="Analyst Utilities" sub="Quick calculations and Excel data clean-up without leaving the workspace." />
      <div className="px-4 space-y-3">
        <Calculator />
        <Transformer />
      </div>
    </div>
  );
}
