"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { Download, Image as ImageIcon } from "lucide-react";
import { buildStatement, METRICS, type StatementKind } from "@/lib/data-providers/sec";
import { getFinancials, getPriceSeries } from "@/lib/data/client";
import { openSession } from "@/lib/workbook-engine/session";
import { SAMPLE_WORKBOOKS } from "@/lib/store/seed";
import { useWorkspace } from "@/lib/store/workspace";
import { Callout, Field, Panel, Seg, toast } from "@/components/ui";
import { download, toCsv } from "@/lib/format";
import { downloadWorkbook } from "@/lib/export/xlsx";

export interface Dataset {
  categories: string[];
  series: { name: string; values: (number | null)[] }[];
  projectedFrom?: number; // index of first projected category
  unitHint?: string;
  source: string;
}

type ChartType = "line" | "column" | "grouped" | "stacked" | "hbar" | "area" | "scatter" | "waterfall" | "actual_forecast" | "indexed" | "heatmap" | "football";

const TERMINAL = ["rgb(113,155,197)", "rgb(216,161,93)", "rgb(62,175,131)", "rgb(201,164,92)", "rgb(215,107,107)", "rgb(155,168,183)"];
const PRESENTATION = ["#1F3864", "#5B7DB1", "#A5A5A5", "#C9A45C", "#44546A", "#8FAADC"];

export function parsePasted(text: string): Dataset | null {
  const rows = text.trim().split(/\r?\n/).map((r) => r.split(/\t|,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((c) => c.replace(/^"|"$/g, "").trim()));
  if (rows.length < 2) return null;
  const num = (s: string) => {
    if (!s || s === "—" || s === "-" || /^n\/?a$/i.test(s)) return null;
    const neg = /^\(.*\)$/.test(s);
    const v = Number(s.replace(/[()$,%x\s]/g, ""));
    if (!Number.isFinite(v)) return null;
    return (neg ? -v : v) / (s.includes("%") ? 100 : 1);
  };
  // header row = periods; first column = series names (Excel layout)
  const header = rows[0].slice(1);
  return { categories: header, series: rows.slice(1).filter((r) => r[0]).map((r) => ({ name: r[0], values: header.map((_, i) => num(r[i + 1] ?? "")) })), source: "Pasted data" };
}

export function ChartBuilder({ initial }: { initial?: { ticker?: string; metrics?: string[]; statement?: StatementKind; freq?: "annual" | "quarterly" | "ltm" } }) {
  const ws = useWorkspace();
  const [src, setSrc] = useState<"financials" | "prices" | "workbook" | "paste">(initial?.ticker ? "financials" : "workbook");
  const [ticker, setTicker] = useState(initial?.ticker ?? "HCA");
  const [statement, setStatement] = useState<StatementKind>(initial?.statement ?? "income");
  const [freq, setFreq] = useState<"annual" | "quarterly" | "ltm">(initial?.freq ?? "annual");
  const [metrics, setMetrics] = useState<string[]>(initial?.metrics ?? ["revenue"]);
  const [priceTickers, setPriceTickers] = useState<string[]>(["SYN.MHP", "SYN.IDX"]);
  const [wbId, setWbId] = useState("wb-master");
  const [wbSeries, setWbSeries] = useState<string[]>([]);
  const [wbOptions, setWbOptions] = useState<{ id: string; label: string }[]>([]);
  const [paste, setPaste] = useState("Period\tFY2023A\tFY2024A\tFY2025A\tFY2026E\tFY2027E\nRevenue\t2,880\t3,120\t3,367\t3,738\t4,125\nEBITDA\t410\t455\t504\t531\t607");
  const [data, setData] = useState<Dataset | null>(null);
  const [type, setType] = useState<ChartType>("column");
  const [theme, setTheme] = useState<"terminal" | "presentation">("terminal");
  const [opt, setOpt] = useState({ title: "", subtitle: "", xLabel: "", yLabel: "", units: "", labels: false, legend: true, grid: true, sourceNote: "", aspect: "16:9", scale: "mm" as "raw" | "mm" | "bn" | "pct", colors: [] as string[] });
  const chartRef = useRef<HTMLDivElement>(null);

  // ----- load data -----
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (src === "financials") {
          const fin = await getFinancials(ticker);
          if (!fin) return alive && setData(null);
          const t = buildStatement(fin.observations, statement, freq, { maxPeriods: freq === "annual" ? 5 : 8 });
          const series = metrics.map((m) => ({ name: METRICS.find((x) => x.id === m)?.label ?? m, values: t.rows.find((r) => r.metric.id === m)?.cells.map((c) => c.value) ?? [] }));
          alive && setData({ categories: t.periods.map((p) => p.label), series, source: fin.basis === "synthetic" ? "Synthetic fixture (fictional company)" : `SEC EDGAR XBRL company facts (${ticker})`, unitHint: "USD" });
          if (!opt.title && alive) setOpt((o) => ({ ...o, title: `${ticker} ${series.map((s) => s.name).join(" & ")}`, units: "$ in millions" }));
        } else if (src === "prices") {
          const all = await Promise.all(priceTickers.map((t) => getPriceSeries(t)));
          const ok = all.filter(Boolean) as NonNullable<(typeof all)[number]>[];
          if (!ok.length) return alive && setData(null);
          const end = ok[0].bars.at(-1)!.time;
          const start = new Date(end);
          start.setFullYear(start.getFullYear() - 1);
          const s0 = start.toISOString().slice(0, 10);
          const dates = ok[0].bars.filter((b) => b.time >= s0).map((b) => b.time).filter((_, i) => i % 5 === 0);
          alive && setData({ categories: dates, series: ok.map((s) => { const base = s.bars.find((b) => b.time >= dates[0])!.adjClose; return { name: s.ticker, values: dates.map((d) => { const b = s.bars.find((x) => x.time >= d); return b ? (b.adjClose / base) * 100 : null; }) }; }), source: ok.map((s) => `${s.ticker}: ${s.provider}`).join("; "), unitHint: "index" });
          if (alive) { setType("indexed"); setOpt((o) => ({ ...o, title: "Indexed total return (1Y, weekly)", units: "Index = 100", scale: "raw" })); }
        } else if (src === "workbook") {
          const s = await openSession(wbId);
          const opts = s.series.map((x) => ({ id: x.id, label: `${x.label} (${x.sheet})` }));
          if (!alive) return;
          setWbOptions(opts);
          const chosen = wbSeries.length ? wbSeries : opts.slice(0, 1).map((o) => o.id);
          if (!wbSeries.length) setWbSeries(chosen);
          const sel = s.series.filter((x) => chosen.includes(x.id));
          if (!sel.length) return setData(null);
          const cats = sel[0].points.map((p) => p.period);
          const firstProj = sel[0].points.findIndex((p) => p.projected);
          setData({ categories: cats, series: sel.map((x) => ({ name: x.label, values: x.points.map((p) => { const v = s.engine.get(p.key); return typeof v === "number" ? v : null; }) })), projectedFrom: firstProj >= 0 ? firstProj : undefined, source: `${s.name} (recalculated workbook formulas${wbId.startsWith("wb-") ? "; synthetic sample" : ""})` });
          if (!opt.title) { setType("actual_forecast"); setOpt((o) => ({ ...o, title: sel.map((x) => x.label).join(" & "), units: "$ in millions", scale: "raw" })); }
        } else {
          setData(parsePasted(paste));
        }
      } catch (e) {
        toast(e instanceof Error ? e.message : "Could not load data", "neg");
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, ticker, statement, freq, metrics.join(), priceTickers.join(), wbId, wbSeries.join(), paste]);

  const scaleF = (v: number | null) => (v === null ? null : opt.scale === "mm" && data?.unitHint === "USD" ? v / 1e6 : opt.scale === "bn" && data?.unitHint === "USD" ? v / 1e9 : opt.scale === "pct" ? v * 100 : v);
  const palette = theme === "terminal" ? TERMINAL : PRESENTATION;
  const color = (i: number) => opt.colors[i] || palette[i % palette.length];
  const fg = theme === "terminal" ? "rgb(var(--muted))" : "#404040";
  const gridC = theme === "terminal" ? "rgb(var(--border))" : "#E0E0E0";
  const rows = useMemo(() => (data ? data.categories.map((c, i) => ({ cat: c, ...Object.fromEntries(data.series.map((s) => [s.name, scaleF(s.values[i])])), ...(data.projectedFrom !== undefined ? Object.fromEntries(data.series.map((s) => [`${s.name} (forecast)`, i >= data.projectedFrom! - 1 ? scaleF(s.values[i]) : null])) : {}), ...Object.fromEntries(data.series.map((s) => [`${s.name}__a`, data.projectedFrom === undefined || i < data.projectedFrom ? scaleF(s.values[i]) : null])) })) : []), [data, opt.scale]); // eslint-disable-line react-hooks/exhaustive-deps

  const fmtTick = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : v.toLocaleString(undefined, { maximumFractionDigits: 2 }));
  const axisProps = { tick: { fill: fg, fontSize: 11 }, stroke: gridC };
  const common = (
    <>
      {opt.grid && <CartesianGrid stroke={gridC} strokeDasharray="2 4" vertical={false} />}
      <Tooltip contentStyle={{ background: theme === "terminal" ? "rgb(var(--elevated))" : "#fff", border: `1px solid ${gridC}`, fontSize: 11, color: theme === "terminal" ? undefined : "#111" }} formatter={(v: any) => (typeof v === "number" ? fmtTick(v) : "—")} />
      {opt.legend && <Legend wrapperStyle={{ fontSize: 11, color: fg }} />}
    </>
  );
  const xAxis = <XAxis dataKey="cat" {...axisProps} label={opt.xLabel ? { value: opt.xLabel, position: "insideBottom", offset: -2, fill: fg, fontSize: 11 } : undefined} />;
  const yAxis = <YAxis {...axisProps} tickFormatter={fmtTick} width={64} label={opt.yLabel ? { value: opt.yLabel, angle: -90, position: "insideLeft", fill: fg, fontSize: 11 } : undefined} />;

  const renderChart = () => {
    if (!data || !data.series.length) return <div className="text-sm text-muted p-6">No data for this selection.</div>;
    const S = data.series;
    switch (type) {
      case "line":
      case "indexed":
        return (
          <LineChart data={rows}>
            {common}
            {xAxis}
            {yAxis}
            {S.map((s, i) => <Line key={s.name} dataKey={s.name} stroke={color(i)} dot={type === "line" ? { r: 2 } : false} strokeWidth={2} isAnimationActive={false}>{opt.labels && <LabelList dataKey={s.name} position="top" fontSize={10} fill={fg} formatter={(v: any) => (typeof v === "number" ? fmtTick(v) : "")} />}</Line>)}
          </LineChart>
        );
      case "actual_forecast":
        return (
          <LineChart data={rows}>
            {common}
            {xAxis}
            {yAxis}
            {S.map((s, i) => [
              <Line key={s.name + "a"} dataKey={`${s.name}__a`} name={`${s.name} (actual)`} stroke={color(i)} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />,
              <Line key={s.name + "f"} dataKey={`${s.name} (forecast)`} stroke={color(i)} strokeDasharray="5 4" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} connectNulls={false} />,
            ])}
          </LineChart>
        );
      case "area":
        return (
          <AreaChart data={rows}>
            {common}
            {xAxis}
            {yAxis}
            {S.map((s, i) => <Area key={s.name} dataKey={s.name} stroke={color(i)} fill={color(i)} fillOpacity={0.2} stackId={undefined} isAnimationActive={false} />)}
          </AreaChart>
        );
      case "column":
      case "grouped":
      case "stacked":
        return (
          <BarChart data={rows}>
            {common}
            {xAxis}
            {yAxis}
            {S.map((s, i) => (
              <Bar key={s.name} dataKey={s.name} fill={color(i)} stackId={type === "stacked" ? "a" : undefined} isAnimationActive={false}>
                {data.projectedFrom !== undefined && rows.map((_, j) => <Cell key={j} fillOpacity={j >= data.projectedFrom! ? 0.45 : 1} />)}
                {opt.labels && <LabelList dataKey={s.name} position="top" fontSize={10} fill={fg} formatter={(v: any) => (typeof v === "number" ? fmtTick(v) : "")} />}
              </Bar>
            ))}
          </BarChart>
        );
      case "hbar":
        return (
          <BarChart data={rows} layout="vertical">
            {common}
            <XAxis type="number" {...axisProps} tickFormatter={fmtTick} />
            <YAxis type="category" dataKey="cat" {...axisProps} width={100} />
            {S.map((s, i) => <Bar key={s.name} dataKey={s.name} fill={color(i)} isAnimationActive={false}>{opt.labels && <LabelList dataKey={s.name} position="right" fontSize={10} fill={fg} />}</Bar>)}
          </BarChart>
        );
      case "scatter": {
        const pts = data.categories.map((c, i) => ({ cat: c, x: scaleF(S[0].values[i]), y: scaleF(S[1]?.values[i] ?? null) })).filter((p) => p.x !== null && p.y !== null);
        return (
          <ScatterChart>
            {common}
            <XAxis type="number" dataKey="x" name={S[0].name} {...axisProps} tickFormatter={fmtTick} />
            <YAxis type="number" dataKey="y" name={S[1]?.name ?? ""} {...axisProps} tickFormatter={fmtTick} />
            <ZAxis range={[60, 60]} />
            <Scatter data={pts} fill={color(0)} isAnimationActive={false}><LabelList dataKey="cat" position="top" fontSize={10} fill={fg} /></Scatter>
          </ScatterChart>
        );
      }
      case "waterfall": {
        const vals = S[0].values.map(scaleF);
        let run = 0;
        const wf = data.categories.map((c, i) => {
          const v = vals[i] ?? 0;
          const isTotal = i === 0 || i === data.categories.length - 1;
          const base = isTotal ? 0 : v >= 0 ? run : run + v;
          const out = { cat: c, base, delta: isTotal ? v : Math.abs(v), up: isTotal ? null : v >= 0 };
          run = isTotal && i === 0 ? v : isTotal ? run : run + v;
          return out;
        });
        return (
          <BarChart data={wf}>
            {common}
            {xAxis}
            {yAxis}
            <Bar dataKey="base" stackId="w" fill="transparent" isAnimationActive={false} legendType="none" />
            <Bar dataKey="delta" stackId="w" isAnimationActive={false} name={S[0].name}>
              {wf.map((d, i) => <Cell key={i} fill={d.up === null ? color(0) : d.up ? (theme === "terminal" ? "rgb(62,175,131)" : "#5B7DB1") : theme === "terminal" ? "rgb(215,107,107)" : "#C00000"} />)}
              {opt.labels && <LabelList dataKey="delta" position="top" fontSize={10} fill={fg} />}
            </Bar>
          </BarChart>
        );
      }
      case "football": {
        // rows: series[0] = low, series[1] = high per category
        const ff = data.categories.map((c, i) => ({ cat: c, range: [scaleF(S[0].values[i]), scaleF(S[1]?.values[i] ?? S[0].values[i])] }));
        return (
          <BarChart data={ff} layout="vertical">
            {common}
            <XAxis type="number" {...axisProps} domain={["auto", "auto"]} tickFormatter={fmtTick} />
            <YAxis type="category" dataKey="cat" {...axisProps} width={140} />
            <Bar dataKey="range" fill={color(0)} isAnimationActive={false} name="Valuation range" />
          </BarChart>
        );
      }
      case "heatmap":
        return <></>;
    }
  };

  const [w, h] = opt.aspect.split(":").map(Number);
  const exportSvg = () => {
    const svg = chartRef.current?.querySelector("svg.recharts-surface");
    if (!svg) return toast("Nothing to export", "neg");
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.querySelectorAll("*").forEach((el) => {
      ["fill", "stroke"].forEach((attr) => {
        const v = el.getAttribute(attr);
        if (v?.includes("var(")) el.setAttribute(attr, getComputedStyle(el as Element).getPropertyValue(attr) || "#888");
      });
    });
    return new XMLSerializer().serializeToString(clone);
  };
  const exportPng = () => {
    const s = exportSvg();
    if (!s) return;
    const svg = chartRef.current!.querySelector("svg.recharts-surface")!;
    const { width, height } = svg.getBoundingClientRect();
    const img = new Image();
    const scale = 3;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width * scale;
      canvas.height = (height + 60) * scale;
      const ctx = canvas.getContext("2d")!;
      ctx.scale(scale, scale);
      ctx.fillStyle = theme === "terminal" ? "#151C25" : "#FFFFFF";
      ctx.fillRect(0, 0, width, height + 60);
      ctx.fillStyle = theme === "terminal" ? "#E6EDF3" : "#1F3864";
      ctx.font = "bold 14px Arial";
      ctx.fillText(opt.title, 8, 18);
      ctx.font = "11px Arial";
      ctx.fillStyle = theme === "terminal" ? "#9BA8B7" : "#595959";
      ctx.fillText([opt.subtitle, opt.units].filter(Boolean).join(" · "), 8, 34);
      ctx.drawImage(img, 0, 40, width, height);
      ctx.font = "9px Arial";
      ctx.fillText(`Source: ${opt.sourceNote || data?.source || ""}`, 8, height + 54);
      canvas.toBlob((b) => b && download(`${(opt.title || "chart").replace(/\s+/g, "_")}.png`, b, "image/png"));
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s);
  };

  const exportTable = async (kind: "csv" | "xlsx") => {
    if (!data) return;
    const header = ["Series", ...data.categories];
    const body = data.series.map((s) => [s.name, ...s.values.map(scaleF)]);
    if (kind === "csv") return download(`${(opt.title || "chart").replace(/\s+/g, "_")}.csv`, `# ${opt.title} · ${opt.units} · Source: ${opt.sourceNote || data.source}\n` + toCsv(header, body), "text/csv");
    await downloadWorkbook((opt.title || "chart").replace(/\s+/g, "_"), [{ name: "Chart data", title: opt.title || "Chart data", subtitle: opt.subtitle, units: opt.units, columns: header.map((x, i) => ({ header: x, format: i === 0 ? "text" : "num", projected: data.projectedFrom !== undefined && i - 1 >= data.projectedFrom })), rows: body, source: opt.sourceNote || data.source, notes: ["Native editable Excel chart objects are not generated in this version; chart the table in Excel (Insert → Chart)."] }]);
  };

  return (
    <div className="grid xl:grid-cols-[340px_minmax(0,1fr)] gap-3">
      <Panel title="Data & options">
        <div className="p-3 space-y-3 text-sm">
          <Field label="Data source">
            <select className="input" value={src} onChange={(e) => { setSrc(e.target.value as any); setOpt((o) => ({ ...o, title: "" })); }}>
              <option value="financials">Financial statements</option>
              <option value="prices">Share prices (indexed)</option>
              <option value="workbook">Workbook model series</option>
              <option value="paste">Paste from Excel / manual</option>
            </select>
          </Field>
          {src === "financials" && (
            <>
              <Field label="Company"><select className="input" value={ticker} onChange={(e) => setTicker(e.target.value)}>{ws.coverage.map((c) => <option key={c.ticker}>{c.ticker}</option>)}</select></Field>
              <div className="flex gap-1"><Seg size="xs" value={statement} onChange={setStatement} options={[{ id: "income", label: "IS" }, { id: "balance", label: "BS" }, { id: "cashflow", label: "CF" }]} /><Seg size="xs" value={freq} onChange={setFreq} options={[{ id: "annual", label: "Annual" }, { id: "quarterly", label: "Qtrly" }, { id: "ltm", label: "LTM" }]} /></div>
              <Field label="Metrics">
                <select multiple className="input h-28" value={metrics} onChange={(e) => setMetrics([...e.target.selectedOptions].map((o) => o.value))}>
                  {METRICS.filter((m) => m.statement === statement).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </Field>
            </>
          )}
          {src === "prices" && (
            <Field label="Tickers (synthetic or uploaded)">
              <select multiple className="input h-28" value={priceTickers} onChange={(e) => setPriceTickers([...e.target.selectedOptions].map((o) => o.value))}>
                {["SYN.MHP", "SYN.CRS", "SYN.BAY", "SYN.SUM", "SYN.LAK", "SYN.PIN", "SYN.IDX", "SYN.HCX"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          )}
          {src === "workbook" && (
            <>
              <Field label="Workbook"><select className="input" value={wbId} onChange={(e) => { setWbId(e.target.value); setWbSeries([]); }}>{[...SAMPLE_WORKBOOKS, ...ws.workbooks].map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></Field>
              <Field label="Series"><select multiple className="input h-28" value={wbSeries} onChange={(e) => setWbSeries([...e.target.selectedOptions].map((o) => o.value))}>{wbOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></Field>
            </>
          )}
          {src === "paste" && (
            <Field label="Paste a table (first row = periods, first column = series)" hint="Tab- or comma-separated; (1,234) and % are parsed">
              <textarea className="input h-32 py-1 font-mono text-2xs" value={paste} onChange={(e) => setPaste(e.target.value)} />
            </Field>
          )}
          <Field label="Chart type">
            <select className="input" value={type} onChange={(e) => setType(e.target.value as ChartType)}>
              {[["column", "Column"], ["grouped", "Grouped column"], ["stacked", "Stacked column"], ["hbar", "Horizontal bar"], ["line", "Line"], ["area", "Area"], ["scatter", "Scatter (series 1 vs 2)"], ["waterfall", "Waterfall (first series)"], ["actual_forecast", "Actual vs forecast"], ["indexed", "Indexed performance"], ["heatmap", "Sensitivity heatmap (grid)"], ["football", "Valuation football field (low/high)"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Seg value={theme} onChange={setTheme} options={[{ id: "terminal", label: "Terminal" }, { id: "presentation", label: "Presentation" }]} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Title"><input className="input" value={opt.title} onChange={(e) => setOpt({ ...opt, title: e.target.value })} /></Field>
            <Field label="Subtitle"><input className="input" value={opt.subtitle} onChange={(e) => setOpt({ ...opt, subtitle: e.target.value })} /></Field>
            <Field label="X axis label"><input className="input" value={opt.xLabel} onChange={(e) => setOpt({ ...opt, xLabel: e.target.value })} /></Field>
            <Field label="Y axis label"><input className="input" value={opt.yLabel} onChange={(e) => setOpt({ ...opt, yLabel: e.target.value })} /></Field>
            <Field label="Units"><input className="input" value={opt.units} onChange={(e) => setOpt({ ...opt, units: e.target.value })} /></Field>
            <Field label="Scale"><select className="input" value={opt.scale} onChange={(e) => setOpt({ ...opt, scale: e.target.value as any })}><option value="raw">As is</option><option value="mm">USD → millions</option><option value="bn">USD → billions</option><option value="pct">× 100 (percent)</option></select></Field>
            <Field label="Aspect ratio"><select className="input" value={opt.aspect} onChange={(e) => setOpt({ ...opt, aspect: e.target.value })}>{["16:9", "4:3", "1:1", "21:9"].map((a) => <option key={a}>{a}</option>)}</select></Field>
            <Field label="Source note"><input className="input" placeholder={data?.source} value={opt.sourceNote} onChange={(e) => setOpt({ ...opt, sourceNote: e.target.value })} /></Field>
          </div>
          <div className="flex gap-3 text-xs">
            {(["labels", "legend", "grid"] as const).map((k) => <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={opt[k]} onChange={(e) => setOpt({ ...opt, [k]: e.target.checked })} />{k === "labels" ? "Data labels" : k[0].toUpperCase() + k.slice(1)}</label>)}
          </div>
          {data && (
            <div className="flex gap-1 flex-wrap">
              {data.series.map((s, i) => <label key={s.name} className="flex items-center gap-1 text-2xs"><input type="color" value={rgbToHex(color(i))} onChange={(e) => setOpt((o) => { const c = [...o.colors]; c[i] = e.target.value; return { ...o, colors: c }; })} />{s.name.slice(0, 16)}</label>)}
            </div>
          )}
        </div>
      </Panel>
      <Panel
        title="Preview"
        actions={
          <>
            <button className="btn-ghost" onClick={exportPng}><ImageIcon size={12} /> PNG</button>
            <button className="btn-ghost" onClick={() => { const s = exportSvg(); if (s) download(`${(opt.title || "chart").replace(/\s+/g, "_")}.svg`, s, "image/svg+xml"); }}>SVG</button>
            <button className="btn-ghost" onClick={() => exportTable("csv")}>CSV</button>
            <button className="btn-ghost" onClick={() => exportTable("xlsx")}><Download size={12} /> XLSX</button>
          </>
        }
      >
        <div className={theme === "presentation" ? "bg-white text-[#111] p-4 m-3 rounded-sm" : "p-4"}>
          <div className={theme === "presentation" ? "text-[15px] font-bold text-[#1F3864]" : "text-md font-semibold"}>{opt.title || "Untitled chart"}</div>
          <div className={theme === "presentation" ? "text-[11px] text-[#595959]" : "text-xs text-muted"}>{[opt.subtitle, opt.units].filter(Boolean).join(" · ")}</div>
          <div ref={chartRef} style={{ aspectRatio: `${w} / ${h}` }} className="w-full mt-2">
            {type === "heatmap" ? <Heatmap data={data} theme={theme} /> : <ResponsiveContainer>{renderChart() as any}</ResponsiveContainer>}
          </div>
          <div className={theme === "presentation" ? "text-[9px] text-[#7F7F7F] mt-1" : "text-2xs text-subtle mt-1"}>
            Source: {opt.sourceNote || data?.source}
            {data?.projectedFrom !== undefined && " · Dashed / lighter = projected periods"}
          </div>
        </div>
        {src === "financials" && data?.source.startsWith("SEC") && <div className="px-4 pb-3"><Callout>Missing periods are left blank, never plotted as zero.</Callout></div>}
      </Panel>
    </div>
  );
}

function Heatmap({ data, theme }: { data: Dataset | null; theme: "terminal" | "presentation" }) {
  if (!data) return null;
  const vals = data.series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return (
    <table className="w-full h-full text-xs font-mono border-collapse">
      <thead><tr><th></th>{data.categories.map((c) => <th key={c} className="px-2 py-1 text-right">{c}</th>)}</tr></thead>
      <tbody>
        {data.series.map((s) => (
          <tr key={s.name}>
            <th className="px-2 text-right">{s.name}</th>
            {s.values.map((v, i) => {
              const t = v === null ? 0 : (v - min) / (max - min || 1);
              return <td key={i} className="px-2 py-1 text-right" style={{ background: v === null ? undefined : theme === "terminal" ? `rgba(${Math.round(215 - 153 * t)},${Math.round(107 + 68 * t)},${Math.round(107 + 24 * t)},0.35)` : `rgba(31,56,100,${0.1 + 0.6 * t})`, color: theme === "presentation" && t > 0.6 ? "#fff" : undefined }}>{v === null ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function rgbToHex(c: string) {
  if (c.startsWith("#")) return c;
  const m = /(\d+),\s*(\d+),\s*(\d+)/.exec(c);
  if (!m) return "#888888";
  return "#" + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, "0")).join("");
}
