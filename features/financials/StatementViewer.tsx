"use client";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Copy, Download, ExternalLink } from "lucide-react";
import { buildStatement, deriveMetrics, type StatementKind, type StatementTable } from "@/lib/data-providers/sec";
import { getFinancials, type CompanyFinancials } from "@/lib/data/client";
import { useAnalystContext } from "@/lib/store/context";
import { BasisBadge, Callout, cx, Seg, Spinner, toast } from "@/components/ui";
import { copyText, download, fmtDate, fmtMm, fmtNum, fmtPct, fmtUsd, toCsv, toTsv } from "@/lib/format";
import { downloadWorkbook } from "@/lib/export/xlsx";

type View = "values" | "yoy" | "seq" | "common";

interface Row {
  id: string;
  label: string;
  unit: string;
  values: (number | null)[];
  cells?: StatementTable["rows"][number]["cells"];
  basis: "reported" | "derived" | "synthetic";
  derivedNote?: string;
}

export function StatementViewer({ ticker, initialMetric }: { ticker: string; initialMetric?: string }) {
  const [fin, setFin] = useState<CompanyFinancials | null | undefined>(undefined);
  const [statement, setStatement] = useState<StatementKind>("income");
  const [freq, setFreq] = useState<"annual" | "quarterly" | "ltm">("annual");
  const [view, setView] = useState<View>("values");
  const [periods, setPeriods] = useState(5);
  const [asOf, setAsOf] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set(initialMetric ? [initialMetric] : ["revenue"]));
  const [chartKind, setChartKind] = useState<"bar" | "line">("bar");
  const { setInspector, setRight, setCtx } = useAnalystContext();

  useEffect(() => {
    setFin(undefined);
    getFinancials(ticker).then(setFin);
  }, [ticker]);
  useEffect(() => setCtx({ statement, period: freq }), [statement, freq, setCtx]);

  const table = useMemo(() => (fin ? buildStatement(fin.observations, statement, freq, { maxPeriods: periods, asOfDate: asOf || undefined, fiscalYearEndMonth: Number(fin.fiscalYearEnd?.slice(0, 2) ?? 12) || 12 }) : null), [fin, statement, freq, periods, asOf]);
  const rows: Row[] = useMemo(() => {
    if (!table || !fin) return [];
    const base: Row[] = table.rows
      .filter((r) => r.cells.some((c) => c.value !== null))
      .map((r) => ({ id: r.metric.id, label: r.metric.label, unit: r.metric.unit, values: r.cells.map((c) => c.value), cells: r.cells, basis: fin.basis === "synthetic" ? "synthetic" : "reported" }));
    if (statement === "income" && fin) {
      const inc = statement === "income" ? table : buildStatement(fin.observations, "income", freq, { maxPeriods: periods });
      const d = deriveMetrics(inc);
      for (const [id, m] of Object.entries(d)) {
        if (m.values.every((v) => v === null)) continue;
        base.push({ id: `derived_${id}`, label: m.label, unit: /margin|growth|%/i.test(m.label) ? "%" : "USD", values: m.values, basis: "derived", derivedNote: id === "ebitda" ? "Application-derived: pretax income + interest expense + D&A (not company-adjusted EBITDA)" : "Application-derived ratio" });
      }
    }
    if (statement === "cashflow") {
      const cfo = base.find((r) => r.id === "cfo");
      const capex = base.find((r) => r.id === "capex");
      if (cfo && capex) base.push({ id: "derived_fcf", label: "Free cash flow (CFO − capex)", unit: "USD", values: cfo.values.map((v, i) => (v !== null && capex.values[i] !== null ? v - capex.values[i]! : null)), basis: "derived", derivedNote: "Application-derived: cash from operations − purchases of PP&E" });
    }
    return base;
  }, [table, fin, statement, freq, periods]);

  const revenue = rows.find((r) => r.id === (statement === "balance" ? "total_assets" : "revenue"));
  const transform = (r: Row, i: number): number | null => {
    const v = r.values[i];
    if (v === null) return null;
    if (view === "values" || r.unit === "%") return v;
    if (view === "common") return r.unit === "USD" && revenue?.values[i] ? v / revenue.values[i]! : null;
    const lag = view === "yoy" && freq === "quarterly" ? 4 : 1;
    const p = r.values[i - lag];
    return p !== null && p !== undefined && p !== 0 ? v / Math.abs(p) - (p < 0 ? -1 : 1) : null;
  };
  const display = (r: Row, v: number | null) => {
    if (v === null) return <span className="text-subtle">—</span>;
    if (view !== "values" && r.unit !== "%") return fmtPct(v);
    if (r.unit === "%") return fmtPct(v);
    if (r.unit === "USD/shares") return fmtUsd(v);
    if (r.unit === "shares") return fmtNum(v / 1e6, 1);
    return fmtMm(v);
  };
  const avg = (r: Row) => {
    const xs = r.values.map((_, i) => transform(r, i)).filter((x): x is number => x !== null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };

  const inspect = (r: Row, i: number) => {
    const c = r.cells?.[i];
    const p = table!.periods[i];
    setInspector({
      title: `${r.label} · ${p.label}`,
      body: (
        <div className="space-y-2 text-sm">
          <div className="font-mono text-lg">{display(r, r.values[i])}</div>
          <div><BasisBadge basis={r.basis} /></div>
          <div className="text-muted">Period ending {fmtDate(p.end)} · units {r.unit === "USD" ? "USD (shown in $ millions)" : r.unit}</div>
          {c?.obs && (
            <div className="space-y-1">
              <div><span className="label">XBRL concept</span> <div className="font-mono text-xs">{c.obs.concept}</div></div>
              <div><span className="label">Filing</span> <div>{c.obs.form} filed {fmtDate(c.obs.filed)}</div></div>
              <div><span className="label">Accession</span> <div className="font-mono text-xs">{c.obs.accn}</div></div>
              <div><span className="label">Fiscal period of filing</span> <div>FY{c.obs.fy} {c.obs.fp}</div></div>
              {c.obs.sourceUrl.startsWith("http") && (
                <a className="btn" href={c.obs.sourceUrl} target="_blank" rel="noreferrer noopener">
                  <ExternalLink size={12} /> Open filing index on SEC.gov
                </a>
              )}
            </div>
          )}
          {c?.derived && <Callout>Derived: {c.derived}</Callout>}
          {r.derivedNote && <Callout>{r.derivedNote}</Callout>}
          {!c?.obs && !r.derivedNote && r.values[i] === null && <Callout tone="warn">Not reported for this period. Shown as unavailable, never as zero.</Callout>}
        </div>
      ),
    });
    setRight(true, "inspector");
  };

  const exportHeader = ["Line item", "Units", "Basis", ...(table?.periods.map((p) => `${p.label} (${p.end})`) ?? [])];
  const exportRows = (filter?: Set<string>) => rows.filter((r) => !filter || filter.has(r.id)).map((r) => [r.label, view !== "values" && r.unit !== "%" ? "%" : r.unit === "USD" ? "USD mm" : r.unit, r.basis, ...r.values.map((_, i) => {
    const v = transform(r, i);
    return v === null ? null : view === "values" && r.unit === "USD" ? v / 1e6 : v;
  })]);
  const sourceNote = fin?.basis === "synthetic" ? "SYNTHETIC data for a fictional company (Equity Tracker fixture)" : `SEC EDGAR XBRL company facts (${fin?.sourceUrl ?? ""}), retrieved ${fin?.retrievedAt ?? ""}; values as latest filed${asOf ? ` as of ${asOf}` : ""}`;

  const copySel = async () => {
    const ok = await copyText(toTsv(exportHeader, exportRows(selected)) + `\nSource: ${sourceNote}`);
    toast(ok ? `Copied ${selected.size} row(s) for Excel` : "Clipboard unavailable", ok ? "pos" : "neg");
  };

  if (fin === undefined) return <Spinner label="Loading financial statements…" />;
  if (fin === null) return <Callout tone="warn" title="Financial statements unavailable">SEC EDGAR data could not be retrieved for {ticker}. Check the ticker or network access; nothing is shown rather than placeholder numbers.</Callout>;

  const chartData = table!.periods.map((p, i) => ({ period: p.label, ...Object.fromEntries(rows.filter((r) => selected.has(r.id)).map((r) => [r.label, (() => { const v = transform(r, i); return v === null ? null : view === "values" && r.unit === "USD" ? v / 1e6 : v; })()])) }));
  const colors = ["rgb(var(--chart))", "rgb(var(--accent))", "rgb(var(--pos))", "rgb(var(--warn))", "rgb(var(--neg))"];

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-border flex-wrap">
        <Seg value={statement} onChange={setStatement} options={[{ id: "income", label: "Income" }, { id: "balance", label: "Balance sheet" }, { id: "cashflow", label: "Cash flow" }]} />
        <Seg value={freq} onChange={setFreq} options={[{ id: "annual", label: "Annual" }, { id: "quarterly", label: "Quarterly" }, { id: "ltm", label: "LTM" }]} />
        <Seg value={view} onChange={setView} options={[{ id: "values", label: "Values" }, { id: "yoy", label: "YoY %" }, { id: "seq", label: freq === "quarterly" ? "QoQ %" : "Period %" }, { id: "common", label: "Common-size" }]} />
        <select className="input h-7" value={periods} onChange={(e) => setPeriods(+e.target.value)} aria-label="Periods">
          {[3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} periods</option>)}
        </select>
        <label className="text-2xs text-subtle flex items-center gap-1" title="Show values as known on this date (as-reported, restatement-aware)">
          as of <input type="date" className="input h-6" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
        </label>
        <div className="ml-auto flex items-center gap-1">
          <BasisBadge basis={fin.basis} />
          <button className="btn-ghost" onClick={copySel} title="Copy selected rows (TSV)"><Copy size={12} /> Copy</button>
          <button className="btn-ghost" onClick={() => download(`${ticker}_${statement}_${freq}.csv`, `# ${sourceNote}\n` + toCsv(exportHeader, exportRows()), "text/csv")}>CSV</button>
          <button
            className="btn-ghost"
            onClick={() =>
              downloadWorkbook(`${ticker}_${statement}_${freq}`, [
                {
                  name: `${statement} ${freq}`,
                  title: `${fin.name} — ${statement === "income" ? "Income statement" : statement === "balance" ? "Balance sheet" : "Cash flow statement"} (${freq})`,
                  subtitle: view === "values" ? "USD values in millions; per-share in USD; shares in millions" : `Displayed as ${view}`,
                  units: "USD mm unless noted",
                  columns: [{ header: "Line item" }, { header: "Units", format: "text" }, { header: "Basis", format: "text" }, ...table!.periods.map((p) => ({ header: p.label, format: (view === "values" ? "mm" : "pct") as "mm" | "pct" }))],
                  rowFormats: rows.map((r) => (r.unit === "%" || view !== "values" ? "pct" : r.unit === "USD/shares" ? "usd" : "mm")),
                  rows: exportRows(),
                  source: sourceNote,
                  notes: ["Blank = not reported for that period (never zero).", "Derived rows are application calculations; formulas described in docs/FINANCIAL_METHODOLOGY.md."],
                  freeze: { rows: 0, cols: 1 },
                },
              ])
            }
          >
            <Download size={12} /> XLSX
          </button>
        </div>
      </div>
      <div className="overflow-auto max-h-[460px]">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-6"></th>
              <th className="min-w-[240px]">{fin.basis === "synthetic" ? "Synthetic" : "USD mm"} · {statement}</th>
              {table!.periods.map((p) => (
                <th key={p.key} className="text-right" title={`Period ending ${p.end}`}>{p.label}</th>
              ))}
              <th className="text-right">Avg</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={cx(r.basis === "derived" && "italic")}>
                <td>
                  <input type="checkbox" checked={selected.has(r.id)} onChange={() => setSelected((s) => { const n = new Set(s); n.has(r.id) ? n.delete(r.id) : n.add(r.id); return n; })} aria-label={`Chart ${r.label}`} />
                </td>
                <td className={cx(r.basis === "derived" ? "text-muted" : "text-fg")}>
                  {r.label}
                  {r.basis === "derived" && <span className="ml-1 text-2xs text-subtle not-italic">derived</span>}
                </td>
                {r.values.map((_, i) => (
                  <td key={i} className={cx("td-num cursor-pointer hover:bg-chart/10", r.cells?.[i]?.derived && "text-muted")} onClick={() => inspect(r, i)} title={r.cells?.[i]?.derived ? `Derived: ${r.cells[i].derived}` : r.cells?.[i]?.obs ? `${r.cells[i].obs!.form} filed ${r.cells[i].obs!.filed}` : undefined}>
                    {display(r, transform(r, i))}
                  </td>
                ))}
                <td className="td-num text-muted">{display(r, avg(r))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">
        {sourceNote}. Click a value to inspect its filing. Italic rows are application-derived. — = not reported.
      </div>
      {selected.size > 0 && (
        <div className="border-t border-border">
          <div className="flex items-center gap-2 px-3 py-1.5">
            <span className="text-sm">Chart: {[...selected].map((id) => rows.find((r) => r.id === id)?.label).filter(Boolean).join(", ")}</span>
            <Seg size="xs" value={chartKind} onChange={setChartKind} options={[{ id: "bar", label: "Column" }, { id: "line", label: "Line" }]} />
            <a className="btn-ghost ml-auto" href={`/charts?ticker=${encodeURIComponent(ticker)}&metrics=${[...selected].join(",")}&statement=${statement}&freq=${freq}`}>Open in Chart Builder</a>
          </div>
          <div className="h-56 px-2 pb-2">
            <ResponsiveContainer>
              {chartKind === "bar" ? (
                <BarChart data={chartData}>
                  <CartesianGrid stroke="rgb(var(--border))" strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="period" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" />
                  <YAxis tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" width={60} tickFormatter={(v) => (view !== "values" ? `${(v * 100).toFixed(0)}%` : v.toLocaleString())} />
                  <Tooltip contentStyle={{ background: "rgb(var(--elevated))", border: "1px solid rgb(var(--border))", fontSize: 11 }} formatter={(v: any) => (typeof v === "number" ? (view !== "values" ? fmtPct(v) : v.toLocaleString(undefined, { maximumFractionDigits: 1 })) : "—")} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {rows.filter((r) => selected.has(r.id)).map((r, i) => <Bar key={r.id} dataKey={r.label} fill={colors[i % colors.length]} isAnimationActive={false} />)}
                </BarChart>
              ) : (
                <LineChart data={chartData}>
                  <CartesianGrid stroke="rgb(var(--border))" strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="period" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" />
                  <YAxis tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" width={60} />
                  <Tooltip contentStyle={{ background: "rgb(var(--elevated))", border: "1px solid rgb(var(--border))", fontSize: 11 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {rows.filter((r) => selected.has(r.id)).map((r, i) => <Line key={r.id} dataKey={r.label} stroke={colors[i % colors.length]} dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />)}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
          <div className="px-3 pb-2 text-2xs text-subtle">Units: {view === "values" ? "USD millions (per-share in USD)" : "percent"}. Gaps = not reported.</div>
        </div>
      )}
    </div>
  );
}
