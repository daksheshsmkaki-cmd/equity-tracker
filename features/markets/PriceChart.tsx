"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, CandlestickSeries, createChart, createSeriesMarkers, HistogramSeries, LineSeries, PriceScaleMode, type IChartApi, type SeriesMarker, type Time } from "lightweight-charts";
import { Camera, Download, Upload } from "lucide-react";
import { getPriceSeries, registerUploadedPrices, type Bar, type PriceSeries } from "@/lib/data/client";
import { useWorkspace } from "@/lib/store/workspace";
import { Badge, Callout, cx, Seg, Spinner, toast } from "@/components/ui";
import { download, fmtPct, fmtUsd, toCsv } from "@/lib/format";
import { downloadWorkbook } from "@/lib/export/xlsx";
import earnings from "@/fixtures/synthetic/earnings_events.json";

const RANGES = ["1D", "5D", "1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX", "Custom"] as const;
type Range = (typeof RANGES)[number];

function cssRgb(name: string, alpha = 1) {
  if (typeof window === "undefined") return "#888";
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim().split(/\s+/).join(",");
  return alpha === 1 ? `rgb(${v})` : `rgba(${v},${alpha})`;
}

function startFor(range: Range, end: string, custom: { from: string; to: string }): string {
  const d = new Date(end + "T00:00:00Z");
  const m: Partial<Record<Range, number>> = { "1M": 1, "3M": 3, "6M": 6, "1Y": 12, "3Y": 36, "5Y": 60 };
  if (range === "MAX") return "0000";
  if (range === "Custom") return custom.from;
  if (range === "YTD") return `${d.getUTCFullYear()}-01-01`;
  if (range === "5D") {
    d.setUTCDate(d.getUTCDate() - 7);
    return d.toISOString().slice(0, 10);
  }
  d.setUTCMonth(d.getUTCMonth() - (m[range] ?? 12));
  return d.toISOString().slice(0, 10);
}

const sma = (bars: { time: string; v: number }[], n: number) => bars.map((b, i) => (i + 1 >= n ? { time: b.time, value: bars.slice(i + 1 - n, i + 1).reduce((s, x) => s + x.v, 0) / n } : null)).filter(Boolean) as { time: string; value: number }[];

export function PriceChart({ ticker, height = 420 }: { ticker: string; height?: number }) {
  const ws = useWorkspace();
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [series, setSeries] = useState<PriceSeries | null | undefined>(undefined);
  const [compare, setCompare] = useState<Record<string, PriceSeries>>({});
  const [range, setRange] = useState<Range>("1Y");
  const [custom, setCustom] = useState({ from: "2025-01-01", to: "2026-11-27" });
  const [kind, setKind] = useState<"line" | "candle">("line");
  const [scale, setScale] = useState<"price" | "log" | "pct" | "index">("price");
  const [opts, setOpts] = useState({ volume: true, ma50: false, ma200: false, drawdown: false, total: false, markers: true, target: true });
  const [hover, setHover] = useState<{ time: string; close: number; open?: number; high?: number; low?: number } | null>(null);
  const [compareSel, setCompareSel] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const thesis = ws.theses.find((t) => t.ticker === ticker);

  useEffect(() => {
    setSeries(undefined);
    getPriceSeries(ticker).then(setSeries);
  }, [ticker]);

  useEffect(() => {
    compareSel.forEach((t) => {
      if (!compare[t]) getPriceSeries(t).then((s) => s && setCompare((c) => ({ ...c, [t]: s })));
    });
  }, [compareSel, compare]);

  const end = series?.bars.at(-1)?.time ?? "2026-11-27";
  const start = startFor(range, end, custom);
  const bars = useMemo(() => (series?.bars ?? []).filter((b) => b.time >= start && (range !== "Custom" || b.time <= custom.to)), [series, start, range, custom.to]);
  const val = (b: Bar) => (opts.total ? b.adjClose : b.close);
  const effectiveScale = compareSel.length && scale === "price" ? "pct" : scale;

  useEffect(() => {
    if (!box.current || !bars.length) return;
    const chart = createChart(box.current, {
      height,
      autoSize: true,
      layout: { background: { color: "transparent" }, textColor: cssRgb("muted"), fontFamily: "var(--font-mono), monospace", fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: cssRgb("border", 0.35) }, horzLines: { color: cssRgb("border", 0.35) } },
      rightPriceScale: { borderColor: cssRgb("border"), mode: effectiveScale === "log" ? PriceScaleMode.Logarithmic : effectiveScale === "pct" ? PriceScaleMode.Percentage : effectiveScale === "index" ? PriceScaleMode.IndexedTo100 : PriceScaleMode.Normal },
      timeScale: { borderColor: cssRgb("border"), rightOffset: 4 },
      crosshair: { mode: 0 },
      handleScroll: true,
      handleScale: true,
    });
    chartRef.current = chart;
    const main =
      kind === "candle" && !opts.total
        ? chart.addSeries(CandlestickSeries, { upColor: cssRgb("pos"), downColor: cssRgb("neg"), wickUpColor: cssRgb("pos"), wickDownColor: cssRgb("neg"), borderVisible: false })
        : chart.addSeries(LineSeries, { color: cssRgb("chart"), lineWidth: 2, priceLineVisible: false, title: ticker });
    if (kind === "candle" && !opts.total) (main as any).setData(bars.map((b) => ({ time: b.time as Time, open: b.open, high: b.high, low: b.low, close: b.close })));
    else (main as any).setData(bars.map((b) => ({ time: b.time as Time, value: val(b) })));

    if (opts.volume && bars.some((b) => b.volume > 0)) {
      const vol = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol", color: cssRgb("subtle", 0.5) });
      chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      vol.setData(bars.map((b) => ({ time: b.time as Time, value: b.volume, color: b.close >= b.open ? cssRgb("pos", 0.35) : cssRgb("neg", 0.35) })));
    }
    const full = (series?.bars ?? []).map((b) => ({ time: b.time, v: val(b) }));
    for (const [n, on, color] of [
      [50, opts.ma50, cssRgb("accent")],
      [200, opts.ma200, cssRgb("warn", 0.7)],
    ] as const) {
      if (!on) continue;
      const s = chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, title: `MA${n}` });
      s.setData(sma(full, n).filter((p) => p.time >= bars[0].time).map((p) => ({ time: p.time as Time, value: p.value })));
    }
    const palette = ["accent", "warn", "pos", "neg"];
    compareSel.forEach((t, i) => {
      const cs = compare[t];
      if (!cs) return;
      const s = chart.addSeries(LineSeries, { color: cssRgb(palette[i % palette.length]), lineWidth: 1, priceLineVisible: false, title: t });
      s.setData(cs.bars.filter((b) => b.time >= bars[0].time && b.time <= bars.at(-1)!.time).map((b) => ({ time: b.time as Time, value: val(b) })));
    });
    if (opts.drawdown) {
      let peak = -Infinity;
      const dd = bars.map((b) => {
        peak = Math.max(peak, val(b));
        return { time: b.time as Time, value: (val(b) / peak - 1) * 100 };
      });
      const s = chart.addSeries(AreaSeries, { lineColor: cssRgb("neg"), topColor: cssRgb("neg", 0.05), bottomColor: cssRgb("neg", 0.3), lineWidth: 1, priceFormat: { type: "custom", formatter: (p: number) => `${p.toFixed(1)}%` }, title: "Drawdown" }, 1);
      s.setData(dd);
      chart.panes()[1]?.setHeight(Math.round(height * 0.22));
    }
    if (opts.target && thesis?.currentPriceTarget && effectiveScale === "price") {
      main.createPriceLine({ price: thesis.currentPriceTarget, color: cssRgb("accent"), lineStyle: 2, lineWidth: 1, axisLabelVisible: true, title: "Current PT" });
      if (thesis.baseline?.currentPriceTarget && thesis.baseline.currentPriceTarget !== thesis.currentPriceTarget)
        main.createPriceLine({ price: thesis.baseline.currentPriceTarget, color: cssRgb("subtle"), lineStyle: 3, lineWidth: 1, axisLabelVisible: true, title: "Original PT" });
    }
    if (opts.markers) {
      const marks: SeriesMarker<Time>[] = [];
      const inRange = (d: string) => d >= bars[0].time && d <= bars.at(-1)!.time;
      const snap = (d: string) => bars.find((b) => b.time >= d)?.time;
      for (const e of earnings.events.filter((x) => x.company === ticker)) if (inRange(e.filed) && snap(e.filed)) marks.push({ time: snap(e.filed)! as Time, position: "aboveBar", color: cssRgb("chart"), shape: "circle", text: `E ${e.period}` });
      for (const c of ws.catalysts.filter((x) => x.ticker === ticker)) if (inRange(c.expectedStart) && snap(c.expectedStart)) marks.push({ time: snap(c.expectedStart)! as Time, position: "belowBar", color: cssRgb("accent"), shape: "square", text: `C: ${c.name.slice(0, 18)}` });
      const p = thesis?.position;
      if (p && inRange(p.entryDate) && snap(p.entryDate)) marks.push({ time: snap(p.entryDate)! as Time, position: "belowBar", color: cssRgb("pos"), shape: "arrowUp", text: "Entry" });
      if (p?.exit && inRange(p.exit.date) && snap(p.exit.date)) marks.push({ time: snap(p.exit.date)! as Time, position: "aboveBar", color: cssRgb("neg"), shape: "arrowDown", text: "Exit" });
      marks.sort((a, b) => String(a.time).localeCompare(String(b.time)));
      createSeriesMarkers(main, marks);
    }
    chart.subscribeCrosshairMove((param) => {
      if (!param.time) return setHover(null);
      const d = param.seriesData.get(main) as any;
      if (!d) return;
      setHover({ time: String(param.time), close: d.close ?? d.value, open: d.open, high: d.high, low: d.low });
    });
    chart.timeScale().fitContent();
    return () => {
      chart.remove();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, kind, effectiveScale, opts, compare, compareSel, height, ws.settings.theme, thesis?.currentPriceTarget]);

  const first = bars[0];
  const last = bars.at(-1);
  const ret = first && last ? val(last) / val(first) - 1 : null;
  const hi = bars.length ? Math.max(...bars.map((b) => b.high)) : null;
  const lo = bars.length ? Math.min(...bars.map((b) => b.low)) : null;

  const exportPng = () => {
    const c = chartRef.current?.takeScreenshot();
    if (!c) return;
    c.toBlob((b) => b && download(`${ticker}_${range}_chart.png`, b, "image/png"));
  };
  const exportData = async (kind: "csv" | "xlsx") => {
    const header = ["Date", "Open", "High", "Low", "Close", "Adj. close", "Volume", "Dividend"];
    const rows = bars.map((b) => [b.time, b.open, b.high, b.low, b.close, b.adjClose, b.volume, b.dividend || null]);
    if (kind === "csv") return download(`${ticker}_${range}_prices.csv`, `# ${series?.provider} · ${series?.adjustment} · ${series?.basis === "synthetic" ? "SYNTHETIC DATA" : ""}\n` + toCsv(header, rows), "text/csv");
    await downloadWorkbook(`${ticker}_${range}_prices`, [
      {
        name: "Prices",
        title: `${ticker} daily prices (${range})`,
        subtitle: series?.basis === "synthetic" ? "SYNTHETIC data for a fictional company" : `Provider: ${series?.provider}`,
        units: `${series?.currency}; close unadjusted, adj. close ${series?.adjustment}`,
        columns: header.map((h, i) => ({ header: h, format: i === 0 ? "text" : i === 6 ? "int" : "num" })),
        rows,
        source: `${series?.provider} · as of ${series?.asOf} · ${series?.delay}`,
        freeze: { rows: 0, cols: 1 },
      },
    ]);
  };

  if (series === undefined) return <Spinner label="Loading price history…" />;
  if (series === null)
    return (
      <div className="p-3 space-y-2">
        <Callout title="No authorised market data for this ticker">
          Equity Tracker does not fabricate or scrape prices. Configure a licensed provider (MARKET_DATA_PROVIDER + MARKET_DATA_API_KEY) or upload a CSV with Date and Close columns (Open/High/Low/Volume/Adj Close optional).
        </Callout>
        <input
          ref={fileRef}
          type="file"
          accept=".csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              setSeries(registerUploadedPrices(ticker, await f.text()));
              toast("Price history uploaded for this session", "pos");
            } catch (err) {
              toast(err instanceof Error ? err.message : "Invalid CSV", "neg");
            }
          }}
        />
        <button className="btn" onClick={() => fileRef.current?.click()}>
          <Upload size={12} /> Upload price CSV
        </button>
      </div>
    );

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-border flex-wrap">
        <div className="inline-flex rounded border border-border overflow-hidden">
          {RANGES.map((r) => (
            <button key={r} disabled={r === "1D"} title={r === "1D" ? "Intraday data not available (daily fixture)" : undefined} onClick={() => setRange(r)} className={cx("h-6 px-1.5 text-2xs border-r last:border-r-0 border-border disabled:opacity-30", range === r ? "bg-elevated text-fg" : "text-muted hover:text-fg")}>
              {r}
            </button>
          ))}
        </div>
        {range === "Custom" && (
          <>
            <input type="date" className="input h-6" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} aria-label="From" />
            <input type="date" className="input h-6" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} aria-label="To" />
          </>
        )}
        <Seg size="xs" value={kind} onChange={setKind} options={[{ id: "line", label: "Line" }, { id: "candle", label: "Candles" }]} />
        <Seg size="xs" value={scale} onChange={setScale} options={[{ id: "price", label: "Price" }, { id: "log", label: "Log" }, { id: "pct", label: "% return" }, { id: "index", label: "Index=100" }]} />
        {(["volume", "ma50", "ma200", "drawdown", "total", "markers", "target"] as const).map((k) => (
          <label key={k} className="text-2xs text-muted flex items-center gap-1">
            <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} />
            {{ volume: "Volume", ma50: "MA50", ma200: "MA200", drawdown: "Drawdown", total: "Total return (adj.)", markers: "Events", target: "Price target" }[k]}
          </label>
        ))}
        <select
          className="input h-6"
          value=""
          onChange={(e) => e.target.value && setCompareSel((c) => (c.includes(e.target.value) ? c : [...c, e.target.value]))}
          aria-label="Compare with"
        >
          <option value="">Compare…</option>
          <option value="SYN.IDX">SYN.IDX benchmark (synthetic)</option>
          <option value="SYN.HCX">SYN.HCX sector (synthetic)</option>
          {ws.coverage.filter((c) => c.ticker !== ticker && c.dataBasis === "synthetic").map((c) => <option key={c.ticker} value={c.ticker}>{c.ticker}</option>)}
        </select>
        {compareSel.map((t) => (
          <button key={t} className="chip border-border text-muted" onClick={() => setCompareSel((c) => c.filter((x) => x !== t))}>
            {t} ×
          </button>
        ))}
        <div className="ml-auto flex gap-1">
          <button className="btn-ghost" onClick={exportPng} title="Export PNG"><Camera size={12} /></button>
          <button className="btn-ghost" onClick={() => exportData("csv")}>CSV</button>
          <button className="btn-ghost" onClick={() => exportData("xlsx")}><Download size={12} /> XLSX</button>
        </div>
      </div>
      <div className="flex items-center gap-4 px-3 py-1.5 text-xs font-mono flex-wrap">
        <span className="text-fg">{ticker}</span>
        {hover ? (
          <span className="text-muted">
            {hover.time} {hover.open !== undefined && <>O {hover.open.toFixed(2)} H {hover.high!.toFixed(2)} L {hover.low!.toFixed(2)} </>}C {hover.close.toFixed(2)}
          </span>
        ) : (
          <span className="text-muted">Last {fmtUsd(last ? val(last) : null)} · {range} {opts.total ? "total" : "price"} return <span className={ret !== null && ret >= 0 ? "text-pos" : "text-neg"}>{fmtPct(ret)}</span> · high {fmtUsd(hi)} · low {fmtUsd(lo)}</span>
        )}
        {series.basis === "synthetic" && <Badge tone="warn">SYNTHETIC PRICES</Badge>}
      </div>
      <div ref={box} style={{ height: height + (opts.drawdown ? Math.round(height * 0.22) : 0) }} className="w-full" />
      <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border flex flex-wrap gap-x-4">
        <span>Provider: {series.provider}</span>
        <span>Currency: {series.currency}</span>
        <span>Last quote: {series.asOf}</span>
        <span>Delay: {series.delay}</span>
        <span>Adjustment: {opts.total ? "dividend-adjusted (total return)" : "unadjusted close (price return)"} — {series.adjustment}</span>
      </div>
    </div>
  );
}
