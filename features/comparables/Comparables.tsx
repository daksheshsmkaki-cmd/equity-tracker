"use client";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, Plus, Sparkles, X } from "lucide-react";
import { buildStatement, deriveMetrics } from "@/lib/data-providers/sec";
import { getFinancials, type CompanyFinancials } from "@/lib/data/client";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { useQuotes } from "@/features/research/useQuotes";
import { stats } from "@/lib/financial-engine";
import { Badge, Callout, cx, Panel, Seg, Spinner, toast } from "@/components/ui";
import { fmtMm, fmtPct, fmtUsd, fmtX } from "@/lib/format";
import { downloadWorkbook } from "@/lib/export/xlsx";

interface CompRow {
  ticker: string;
  name: string;
  basis: string;
  price: number | null;
  priceSource: string;
  shares: number | null;
  mcap: number | null;
  netDebt: number | null;
  ev: number | null;
  revenue: number | null;
  ebitda: number | null;
  ebit: number | null;
  eps: number | null;
  revGrowth: number | null;
  ebitdaGrowth: number | null;
  ebitdaMargin: number | null;
  roic: number | null;
  fcf: number | null;
  evRev: number | null;
  evEbitda: number | null;
  evEbit: number | null;
  pe: number | null;
  fcfYield: number | null;
  period: string;
}

function metricsFor(fin: CompanyFinancials, price: number | null, priceSource: string): CompRow {
  const inc = buildStatement(fin.observations, "income", "annual", { maxPeriods: 2 });
  const bal = buildStatement(fin.observations, "balance", "annual", { maxPeriods: 1 });
  const cf = buildStatement(fin.observations, "cashflow", "annual", { maxPeriods: 1 });
  const g = (t: typeof inc, id: string, i = -1) => {
    const r = t.rows.find((x) => x.metric.id === id);
    if (!r) return null;
    return r.cells.at(i)?.value ?? null;
  };
  const d = deriveMetrics(inc);
  const rev = g(inc, "revenue");
  const revPrev = g(inc, "revenue", -2);
  const ebitda = d.ebitda.values.at(-1) ?? null;
  const ebitdaPrev = d.ebitda.values.at(-2) ?? null;
  const ebit = g(inc, "operating_income") ?? (g(inc, "pretax_income") !== null && g(inc, "interest_expense") !== null ? g(inc, "pretax_income")! + g(inc, "interest_expense")! : null);
  const eps = g(inc, "eps_diluted");
  const shares = g(inc, "diluted_shares");
  const debt = g(bal, "long_term_debt");
  const cash = g(bal, "cash");
  const equity = g(bal, "equity");
  const tax = g(inc, "income_tax");
  const pretax = g(inc, "pretax_income");
  const fcf = g(cf, "cfo") !== null && g(cf, "capex") !== null ? g(cf, "cfo")! - g(cf, "capex")! : null;
  const mcap = price !== null && shares !== null ? price * shares : null;
  const netDebt = debt !== null && cash !== null ? debt - cash : null;
  const ev = mcap !== null && netDebt !== null ? mcap + netDebt : null;
  const taxRate = tax !== null && pretax ? Math.min(Math.max(tax / pretax, 0), 0.4) : 0.24;
  const investedCapital = debt !== null && equity !== null ? debt + equity : null;
  const div = (a: number | null, b: number | null) => (a !== null && b !== null && b > 0 ? a / b : null);
  return {
    ticker: fin.ticker,
    name: fin.name,
    basis: fin.basis,
    price,
    priceSource,
    shares,
    mcap,
    netDebt,
    ev,
    revenue: rev,
    ebitda,
    ebit,
    eps,
    revGrowth: rev !== null && revPrev ? rev / revPrev - 1 : null,
    ebitdaGrowth: ebitda !== null && ebitdaPrev ? ebitda / ebitdaPrev - 1 : null,
    ebitdaMargin: div(ebitda, rev),
    roic: ebit !== null && investedCapital && investedCapital > 0 ? (ebit * (1 - taxRate)) / investedCapital : null,
    fcf,
    evRev: div(ev, rev),
    evEbitda: div(ev, ebitda),
    evEbit: div(ev, ebit),
    pe: div(price, eps),
    fcfYield: fcf !== null && mcap ? fcf / mcap : null,
    period: inc.periods.at(-1)?.label ?? "—",
  };
}

const MULTIPLES = [
  { id: "evRev", label: "EV / Revenue" },
  { id: "evEbitda", label: "EV / EBITDA" },
  { id: "evEbit", label: "EV / EBIT" },
  { id: "pe", label: "P / E" },
] as const;

export function Comparables({ ticker }: { ticker: string }) {
  const ws = useWorkspace();
  const quotes = useQuotes();
  const askClaude = useAnalystContext((s) => s.askClaude);
  const set = ws.comps[ticker] ?? { peers: [], reasons: {}, excluded: [] };
  const [fins, setFins] = useState<Record<string, CompanyFinancials | null>>({});
  const [outliers, setOutliers] = useState(false);
  const [weighting, setWeighting] = useState<"equal" | "mcap">("equal");
  const [add, setAdd] = useState("");
  const [reason, setReason] = useState("");
  const all = [ticker, ...set.peers];

  useEffect(() => {
    all.forEach((t) => {
      if (!(t in fins)) getFinancials(t).then((f) => setFins((x) => ({ ...x, [t]: f })));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all.join(",")]);

  const rows = useMemo(
    () =>
      all
        .map((t) => {
          const f = fins[t];
          if (!f) return null;
          const q = quotes[t];
          return metricsFor({ ...f, name: ws.coverage.find((c) => c.ticker === t)?.name ?? f.name }, q?.price ?? null, q ? `${q.basis} ${q.asOf}` : "no authorised price");
        })
        .filter(Boolean) as CompRow[],
    [fins, quotes, all, ws.coverage],
  );
  const subject = rows.find((r) => r.ticker === ticker);
  const peers = rows.filter((r) => r.ticker !== ticker && !set.excluded.includes(r.ticker));
  const statFor = (k: keyof CompRow) => stats(peers.map((p) => p[k] as number | null), { excludeOutliers: outliers, weights: weighting === "mcap" ? peers.map((p) => p.mcap ?? 0) : undefined });

  const implied = MULTIPLES.map((m) => {
    const st = statFor(m.id);
    const metric = m.id === "evRev" ? subject?.revenue : m.id === "evEbitda" ? subject?.ebitda : m.id === "evEbit" ? subject?.ebit : subject?.eps;
    const toPx = (mult: number | null) => {
      if (mult === null || metric === null || metric === undefined || !subject) return null;
      if (m.id === "pe") return mult * metric;
      if (subject.netDebt === null || !subject.shares) return null;
      return (mult * metric - subject.netDebt) / subject.shares;
    };
    const center = weighting === "mcap" ? st.weightedMean : st.median;
    return { ...m, st, low: toPx(st.min), mid: toPx(center), high: toPx(st.max) };
  });

  const missingPrices = rows.filter((r) => r.price === null);
  const cols: { k: keyof CompRow; label: string; f: (v: number | null) => string }[] = [
    { k: "price", label: "Price", f: fmtUsd },
    { k: "mcap", label: "Mkt cap", f: fmtMm },
    { k: "ev", label: "EV", f: fmtMm },
    { k: "revenue", label: "Revenue", f: fmtMm },
    { k: "ebitda", label: "EBITDA*", f: fmtMm },
    { k: "ebit", label: "EBIT", f: fmtMm },
    { k: "eps", label: "EPS", f: fmtUsd },
    { k: "revGrowth", label: "Rev g", f: fmtPct },
    { k: "ebitdaGrowth", label: "EBITDA g", f: fmtPct },
    { k: "ebitdaMargin", label: "EBITDA m", f: fmtPct },
    { k: "roic", label: "ROIC", f: fmtPct },
    { k: "fcf", label: "FCF", f: fmtMm },
    { k: "evRev", label: "EV/Rev", f: (v) => fmtX(v, 2) },
    { k: "evEbitda", label: "EV/EBITDA", f: fmtX },
    { k: "evEbit", label: "EV/EBIT", f: fmtX },
    { k: "pe", label: "P/E", f: fmtX },
    { k: "fcfYield", label: "FCF yld", f: fmtPct },
  ];

  const exportXlsx = () => {
    const header = ["Company", "Ticker", "Period", "Price", "Diluted shares (mm)", "Market cap", "Net debt", "EV", "Revenue", "EBITDA*", "EBIT", "EPS", "EV/Revenue", "EV/EBITDA", "EV/EBIT", "P/E", "Included (1/0)"];
    const r0 = 6;
    const body = rows.map((r, i) => {
      const n = r0 + i;
      return [r.name, r.ticker, r.period, r.price, r.shares !== null ? r.shares / 1e6 : null, { formula: `IF(AND(ISNUMBER(D${n}),ISNUMBER(E${n})),D${n}*E${n},"")`, format: "mm" as const }, r.netDebt !== null ? r.netDebt / 1e6 : null, { formula: `IF(ISNUMBER(F${n}),F${n}+G${n},"")`, format: "mm" as const }, r.revenue !== null ? r.revenue / 1e6 : null, r.ebitda !== null ? r.ebitda / 1e6 : null, r.ebit !== null ? r.ebit / 1e6 : null, r.eps, { formula: `IFERROR(H${n}/I${n},"")`, format: "x" as const }, { formula: `IFERROR(H${n}/J${n},"")`, format: "x" as const }, { formula: `IFERROR(H${n}/K${n},"")`, format: "x" as const }, { formula: `IFERROR(D${n}/L${n},"")`, format: "x" as const }, r.ticker === ticker || set.excluded.includes(r.ticker) ? 0 : 1];
    });
    const last = r0 + rows.length - 1;
    const statsRows = ["AVERAGE", "MEDIAN", "MAX", "MIN"].map((fn) => [`${fn === "AVERAGE" ? "Mean" : fn[0] + fn.slice(1).toLowerCase()} (included peers)`, "", "", null, null, null, null, null, null, null, null, null, ...["M", "N", "O", "P"].map((c) => ({ formula: fn === "AVERAGE" ? `AVERAGEIF($Q$${r0}:$Q$${last},1,${c}${r0}:${c}${last})` : `${fn}(${c}${r0}:${c}${last})`, format: "x" as const })), null]);
    downloadWorkbook(`${ticker}_Comparable_Companies`, [
      {
        name: "Comps",
        title: `Comparable company analysis — ${ticker}`,
        subtitle: "Multiples are live Excel formulas. *EBITDA = pretax income + interest + D&A (application-derived).",
        units: "USD millions except per-share data",
        columns: header.map((h, i) => ({ header: h, format: i < 3 ? "text" : i === 3 || i === 11 ? "usd" : i >= 12 && i <= 15 ? "x" : i === 16 ? "int" : "mm" })),
        rows: [...body, [], ...statsRows],
        inputCells: body.flatMap((_, ri) => [3, 4, 6, 8, 9, 10, 11].map((col) => ({ row: ri, col }))),
        source: rows.map((r) => `${r.ticker}: ${r.basis === "synthetic" ? "synthetic fixture" : "SEC XBRL"}; price ${r.priceSource}`).join(" · "),
        notes: ["Forward (NTM) estimates are not included: no authorised consensus source is configured.", ...Object.entries(set.reasons).map(([t, why]) => `${t}: ${why}`)],
      },
    ]);
  };

  if (!subject) return <Spinner label="Loading peer fundamentals…" />;
  return (
    <div className="space-y-3 p-3">
      {missingPrices.length > 0 && (
        <Callout tone="warn" title="Market data required for multiples">
          No authorised price for {missingPrices.map((r) => r.ticker).join(", ")}. Enter a price from a licensed source to compute market cap, EV and multiples:
          <span className="inline-flex gap-1 ml-2">
            {missingPrices.map((r) => (
              <PriceInput key={r.ticker} ticker={r.ticker} />
            ))}
          </span>
        </Callout>
      )}
      <Panel
        title={<span>Comparable companies · {subject.period} {subject.basis === "synthetic" && <Badge tone="warn">SYNTHETIC</Badge>}</span>}
        actions={
          <>
            <label className="text-2xs text-muted flex items-center gap-1"><input type="checkbox" checked={outliers} onChange={(e) => setOutliers(e.target.checked)} /> exclude outliers (1.5×IQR)</label>
            <Seg size="xs" value={weighting} onChange={setWeighting} options={[{ id: "equal", label: "Median" }, { id: "mcap", label: "Mkt-cap wtd" }]} />
            <button className="btn-ghost" onClick={() => askClaude(`Suggest comparable companies for ${ticker} based on business model, revenue composition, growth, profitability and size. Explain why each is comparable and flag weak comparables in the current set (${set.peers.join(", ")}).`)}>
              <Sparkles size={12} /> Claude peer suggestions
            </button>
            <button className="btn" onClick={exportXlsx}><Download size={12} /> Excel</button>
          </>
        }
      >
        <div className="overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Company</th>
                {cols.map((c) => <th key={c.k} className="text-right">{c.label}</th>)}
                <th>Comparability rationale</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const excluded = set.excluded.includes(r.ticker);
                return (
                  <tr key={r.ticker} className={cx(r.ticker === ticker && "[&>td]:bg-accent/5 font-medium", excluded && "opacity-50")}>
                    <td>
                      <span className="font-mono text-xs mr-1">{r.ticker}</span>
                      <span className="text-muted text-xs">{r.name.slice(0, 26)}</span>
                    </td>
                    {cols.map((c) => <td key={c.k} className="td-num">{c.f(r[c.k] as number | null)}</td>)}
                    <td className="text-xs text-muted max-w-[260px] truncate" title={set.reasons[r.ticker]}>{r.ticker === ticker ? "Subject company" : set.reasons[r.ticker] ?? <span className="text-warn">No rationale recorded</span>}</td>
                    <td className="whitespace-nowrap">
                      {r.ticker !== ticker && (
                        <>
                          <button className="btn-ghost h-6 text-2xs" onClick={() => ws.setComps(ticker, { ...set, excluded: excluded ? set.excluded.filter((x) => x !== r.ticker) : [...set.excluded, r.ticker] })}>{excluded ? "include" : "exclude"}</button>
                          <button className="btn-ghost h-6" aria-label="Remove peer" onClick={() => ws.setComps(ticker, { ...set, peers: set.peers.filter((x) => x !== r.ticker) })}><X size={11} /></button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
              {(["mean", "median", "min", "max"] as const).map((s) => (
                <tr key={s} className="[&>td]:bg-elevated/40">
                  <td className="text-xs uppercase text-subtle">{s === "mean" && weighting === "mcap" ? "Mkt-cap wtd mean" : s} ({peers.length - (outliers ? 0 : 0)} peers)</td>
                  {cols.map((c) => {
                    const st = statFor(c.k);
                    const v = s === "mean" && weighting === "mcap" ? st.weightedMean : (st[s] as number | null);
                    return <td key={c.k} className="td-num text-muted">{["price", "mcap", "ev", "revenue", "ebitda", "ebit", "eps", "fcf"].includes(c.k) ? "" : c.f(v)}</td>;
                  })}
                  <td colSpan={2}></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center gap-2 px-3 py-2 border-t border-border flex-wrap">
          <input className="input w-28" placeholder="Ticker" value={add} onChange={(e) => setAdd(e.target.value.toUpperCase())} aria-label="Peer ticker" />
          <input className="input flex-1 min-w-[220px]" placeholder="Why is it comparable? (required)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Comparability rationale" />
          <button
            className="btn"
            disabled={!add || reason.trim().length < 8}
            onClick={() => {
              ws.setComps(ticker, { ...set, peers: [...new Set([...set.peers, add])], reasons: { ...set.reasons, [add]: reason.trim() } });
              setAdd("");
              setReason("");
              toast(`Added ${add} to the peer set`, "pos");
            }}
          >
            <Plus size={12} /> Add peer
          </button>
          <span className="text-2xs text-subtle">*EBITDA = pretax income + interest + D&A (derived). LTM/forward estimates require authorised data; none are invented.</span>
        </div>
      </Panel>
      <Panel title="Implied valuation & football field (per share)">
        <div className="grid lg:grid-cols-2 gap-3 p-3">
          <table className="tbl">
            <thead>
              <tr>
                <th>Method</th>
                <th className="text-right">Low</th>
                <th className="text-right">{weighting === "mcap" ? "Wtd mean" : "Median"}</th>
                <th className="text-right">High</th>
                <th className="text-right">Multiple range</th>
              </tr>
            </thead>
            <tbody>
              {implied.map((m) => (
                <tr key={m.id}>
                  <td>{m.label}</td>
                  <td className="td-num">{fmtUsd(m.low)}</td>
                  <td className="td-num">{fmtUsd(m.mid)}</td>
                  <td className="td-num">{fmtUsd(m.high)}</td>
                  <td className="td-num text-muted">{fmtX(m.st.min)}–{fmtX(m.st.max)}</td>
                </tr>
              ))}
              <tr>
                <td className="text-muted">Current price</td>
                <td colSpan={4} className="td-num">{fmtUsd(subject.price)} <span className="text-2xs text-subtle">({subject.priceSource})</span></td>
              </tr>
            </tbody>
          </table>
          <div className="h-48">
            <ResponsiveContainer>
              <BarChart layout="vertical" data={implied.filter((m) => m.low !== null && m.high !== null).map((m) => ({ name: m.label, range: [m.low, m.high] }))} margin={{ left: 20, right: 20 }}>
                <CartesianGrid stroke="rgb(var(--border))" strokeDasharray="2 4" horizontal={false} />
                <XAxis type="number" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" domain={["auto", "auto"]} tickFormatter={(v) => `$${v.toFixed(0)}`} />
                <YAxis type="category" dataKey="name" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" width={84} />
                <Tooltip contentStyle={{ background: "rgb(var(--elevated))", border: "1px solid rgb(var(--border))", fontSize: 11 }} formatter={(v: any) => (Array.isArray(v) ? `$${v[0].toFixed(2)} – $${v[1].toFixed(2)}` : v)} />
                <Bar dataKey="range" fill="rgb(var(--chart))" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </Panel>
    </div>
  );
}

function PriceInput({ ticker }: { ticker: string }) {
  const setManualPrice = useWorkspace((s) => s.setManualPrice);
  const [v, setV] = useState("");
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono text-xs">{ticker}</span>
      <input className="input w-20 h-6" placeholder="price" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn h-6" disabled={!(+v > 0)} onClick={() => { setManualPrice(ticker, +v, new Date().toISOString().slice(0, 10), "Analyst-entered (licensed source)"); toast(`Price recorded for ${ticker} (analyst-entered)`, "pos"); }}>Set</button>
    </span>
  );
}
