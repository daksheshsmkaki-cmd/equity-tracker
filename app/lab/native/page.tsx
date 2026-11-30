"use client";
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/shell/AppShell";
import { Callout, Field, Metric, Panel } from "@/components/ui";
import { nativeModelWorkbook, runNativeModel, type NativeInputs } from "@/lib/financial-engine/native-model";
import { download, fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import { useAnalystContext } from "@/lib/store/context";

const DEFAULTS: NativeInputs = {
  company: "Northfield Components (fictional)",
  baseRevenue: 1840,
  growth: [0.06, 0.055, 0.05, 0.045, 0.04],
  ebitdaMargin: [0.182, 0.186, 0.19, 0.193, 0.195],
  daPct: 0.038,
  capexPct: 0.045,
  nwcPct: 0.12,
  taxRate: 0.25,
  wacc: 0.09,
  terminalGrowth: 0.025,
  exitMultiple: 9,
  netDebt: 620,
  dilutedShares: 74.5,
  currentPrice: 31,
  peerEvEbitda: 9.5,
};

export default function NativeModelsPage() {
  const [i, setI] = useState<NativeInputs>(DEFAULTS);
  const setCtx = useAnalystContext((s) => s.setCtx);
  useEffect(() => setCtx({ page: "native-model", workbookId: undefined, workbookName: undefined }), [setCtx]);
  const r = useMemo(() => runNativeModel(i), [i]);
  const num = (k: keyof NativeInputs, label: string, pct = false) => (
    <Field label={label}>
      <input className="input font-mono" type="number" step="any" value={pct ? +((i[k] as number) * 100).toFixed(4) : (i[k] as number) ?? ""} onChange={(e) => setI({ ...i, [k]: e.target.value === "" ? null : pct ? +e.target.value / 100 : +e.target.value })} />
    </Field>
  );
  const arr = (k: "growth" | "ebitdaMargin", label: string) => (
    <Field label={`${label} (%) Y1–Y5`}>
      <div className="flex gap-1">
        {i[k].map((v, t) => <input key={t} className="input w-full font-mono" type="number" step="any" value={+(v * 100).toFixed(3)} onChange={(e) => setI({ ...i, [k]: i[k].map((x, j) => (j === t ? +e.target.value / 100 : x)) })} />)}
      </div>
    </Field>
  );
  return (
    <div className="pb-6">
      <PageHeader title="Native financial models" sub="Operating forecast → FCFF → DCF (perpetuity & exit multiple), multiples valuation and reverse DCF. Deterministic engine; exports a formula-driven workbook." actions={<button className="btn-primary" onClick={async () => download(`${i.company.replace(/\W+/g, "_")}_Native_DCF.xlsx`, (await nativeModelWorkbook(i)) as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}><Download size={13} /> Export formula workbook</button>} />
      <div className="px-4 grid xl:grid-cols-[420px_minmax(0,1fr)] gap-3">
        <Panel title="Assumptions">
          <div className="p-3 grid grid-cols-2 gap-2">
            <div className="col-span-2"><Field label="Company"><input className="input" value={i.company} onChange={(e) => setI({ ...i, company: e.target.value })} /></Field></div>
            {num("baseRevenue", "Base-year revenue ($mm)")}
            {num("taxRate", "Tax rate (%)", true)}
            <div className="col-span-2">{arr("growth", "Revenue growth")}</div>
            <div className="col-span-2">{arr("ebitdaMargin", "EBITDA margin")}</div>
            {num("daPct", "D&A (% rev)", true)}
            {num("capexPct", "Capex (% rev)", true)}
            {num("nwcPct", "NWC (% rev)", true)}
            {num("wacc", "WACC (%)", true)}
            {num("terminalGrowth", "Terminal growth (%)", true)}
            {num("exitMultiple", "Exit EV/EBITDA (x)")}
            {num("netDebt", "Net debt ($mm)")}
            {num("dilutedShares", "Diluted shares (mm)")}
            {num("currentPrice", "Current price ($, for reverse DCF)")}
            {num("peerEvEbitda", "Peer EV/NTM EBITDA (x)")}
          </div>
        </Panel>
        <div className="space-y-3 min-w-0">
          {r.errors.length > 0 && <Callout tone="neg" title="Invalid assumptions">{r.errors.join("; ")}</Callout>}
          <div className="panel grid grid-cols-2 md:grid-cols-5 divide-x divide-border">
            <Metric label="Price — perpetuity DCF" value={fmtUsd(r.perp?.perShare)} sub={r.perp ? `TV ${fmtPct(r.perp.terminalShareOfEv)} of EV` : "WACC must exceed g"} />
            <Metric label="Price — exit multiple DCF" value={fmtUsd(r.exit.perShare)} sub={`implied g ${fmtPct(r.exit.impliedPerpetuityGrowth, 2)}`} />
            <Metric label="Price — peer multiple" value={fmtUsd(r.multiples)} sub="EV/NTM EBITDA × Y1 EBITDA" />
            <Metric label="Reverse DCF implied g" value={fmtPct(r.impliedG, 2)} sub={r.marketEv ? `market EV $${fmtNum(r.marketEv, 0)}mm` : "enter price"} />
            <Metric label="Implied exit multiple (perp.)" value={r.perp?.impliedExitMultiple ? `${r.perp.impliedExitMultiple.toFixed(1)}x` : "—"} />
          </div>
          <Panel title="Forecast & free cash flow ($mm)">
            <div className="overflow-auto">
              <table className="tbl">
                <thead><tr><th>Line</th>{r.rows.map((x) => <th key={x.year} className="text-right">Year {x.year}</th>)}</tr></thead>
                <tbody>
                  {(["revenue", "ebitda", "da", "ebit", "capex", "dNwc", "fcff"] as const).map((k) => (
                    <tr key={k} className={k === "fcff" ? "font-semibold" : ""}>
                      <td>{{ revenue: "Revenue", ebitda: "EBITDA", da: "D&A", ebit: "EBIT", capex: "Capex", dNwc: "Increase in NWC", fcff: "Unlevered FCF (FCFF)" }[k]}</td>
                      {r.rows.map((x) => <td key={x.year} className="td-num">{fmtNum(x[k])}</td>)}
                    </tr>
                  ))}
                  {r.perp && (
                    <tr><td className="text-muted">PV of FCFF @ WACC</td>{r.perp.pvFcff.map((v, t) => <td key={t} className="td-num text-muted">{fmtNum(v)}</td>)}</tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Enterprise-to-equity bridge">
            <table className="tbl">
              <thead><tr><th></th><th className="text-right">Perpetuity</th><th className="text-right">Exit multiple</th></tr></thead>
              <tbody>
                <tr><td>Sum of PV (FCFF)</td><td className="td-num">{fmtNum(r.perp?.sumPvFcff)}</td><td className="td-num">{fmtNum(r.exit.sumPvFcff)}</td></tr>
                <tr><td>Terminal value</td><td className="td-num">{fmtNum(r.perp?.terminalValue)}</td><td className="td-num">{fmtNum(r.exit.terminalValue)}</td></tr>
                <tr><td>PV of terminal value</td><td className="td-num">{fmtNum(r.perp?.pvTerminalValue)}</td><td className="td-num">{fmtNum(r.exit.pvTerminalValue)}</td></tr>
                <tr className="font-semibold"><td>Enterprise value</td><td className="td-num">{fmtNum(r.perp?.enterpriseValue)}</td><td className="td-num">{fmtNum(r.exit.enterpriseValue)}</td></tr>
                <tr><td>Less: net debt</td><td className="td-num">({fmtNum(i.netDebt)})</td><td className="td-num">({fmtNum(i.netDebt)})</td></tr>
                <tr className="font-semibold"><td>Equity value</td><td className="td-num">{fmtNum(r.perp?.equityValue)}</td><td className="td-num">{fmtNum(r.exit.equityValue)}</td></tr>
                <tr className="font-semibold"><td>Per share</td><td className="td-num">{fmtUsd(r.perp?.perShare)}</td><td className="td-num">{fmtUsd(r.exit.perShare)}</td></tr>
              </tbody>
            </table>
            <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Methodology: docs/FINANCIAL_METHODOLOGY.md. FCFF = EBIT×(1−t) + D&A − capex − ΔNWC. End-of-year discounting.</div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
