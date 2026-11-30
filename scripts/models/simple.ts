/** Smaller standalone sample workbooks for fictional companies (synthetic data). */
import { FMT, ModelBuilder, type RowDef, type SheetDef } from "./builder";


export const NORTHFIELD = {
  name: "Northfield Components Corp. (fictional)",
  baseRevenue: 1840.0,
  growth: [0.06, 0.055, 0.05, 0.045, 0.04],
  ebitdaMargin: [0.182, 0.186, 0.19, 0.193, 0.195],
  da: 0.038,
  capex: 0.045,
  nwc: 0.12,
  tax: 0.25,
  wacc: 0.09,
  tg: 0.025,
  exit: 9.0,
  netDebt: 620,
  shares: 74.5,
};

/** Standalone DCF on a fictional industrial company. */
export function dcfWorkbook(): ModelBuilder {
  const N = NORTHFIELD;
  const rows: RowDef[] = [
    { type: "title", label: `${N.name} — DCF Valuation` },
    { type: "subtitle", label: "SYNTHETIC data for a fictional company. $ in millions except per share." },
    { type: "blank" },
    { type: "header", label: "Line item", cells: { E: "FY2025A" } },
    { type: "section", label: "Assumptions" },
    { key: "growth", label: "Revenue growth", unit: "%", fmt: FMT.pct, proj: (c) => N.growth[c.i] },
    { key: "margin", label: "EBITDA margin", unit: "%", fmt: FMT.pct, proj: (c) => N.ebitdaMargin[c.i] },
    { key: "da", label: "D&A (% of revenue)", unit: "%", fmt: FMT.pct, proj: () => N.da },
    { key: "capex", label: "Capex (% of revenue)", unit: "%", fmt: FMT.pct, proj: () => N.capex },
    { key: "nwc", label: "Net working capital (% of revenue)", unit: "%", fmt: FMT.pct, proj: () => N.nwc },
    { key: "tax", label: "Tax rate", unit: "%", fmt: FMT.pct, single: () => N.tax, name: "Tax_Rate" },
    { key: "wacc", label: "WACC", unit: "%", fmt: FMT.pct2, single: () => N.wacc, name: "WACC" },
    { key: "tg", label: "Terminal growth rate", unit: "%", fmt: FMT.pct2, single: () => N.tg, name: "Terminal_Growth" },
    { key: "nd", label: "Net debt", unit: "$mm", fmt: FMT.mm, single: () => N.netDebt, name: "Net_Debt" },
    { key: "sh", label: "Diluted shares outstanding", unit: "mm", fmt: FMT.num2, single: () => N.shares, name: "Diluted_Shares" },
    { type: "section", label: "Free cash flow" },
    { key: "rev", label: "Revenue", unit: "$mm", fmt: FMT.mm, cells: { E: N.baseRevenue }, proj: (c) => `=${c.prev}17*(1+${c.col}6)` },
    { key: "ebitda", label: "EBITDA", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}17*${c.col}7` },
    { key: "daAmt", label: "D&A", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}17*${c.col}8` },
    { key: "ebit", label: "EBIT", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}18-${c.col}19` },
    { key: "nopat", label: "NOPAT", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}20*(1-Tax_Rate)` },
    { key: "capexAmt", label: "Capex", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}17*${c.col}9` },
    { key: "nwcAmt", label: "Net working capital", unit: "$mm", fmt: FMT.mm, cells: { E: `=E17*${N.nwc}` }, proj: (c) => `=${c.col}17*${c.col}10` },
    { key: "ufcf", label: "Unlevered free cash flow", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=${c.col}21+${c.col}19-${c.col}22-(${c.col}23-${c.prev}23)` },
    { key: "pv", label: "PV of UFCF", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}24/(1+WACC)^${c.t}` },
    { type: "section", label: "Valuation" },
    { key: "tv", label: "Terminal value (perpetuity)", unit: "$mm", fmt: FMT.mm, single: () => "=IF(WACC>Terminal_Growth,J24*(1+Terminal_Growth)/(WACC-Terminal_Growth),NA())" },
    { key: "ev", label: "Enterprise value", unit: "$mm", fmt: FMT.mm, name: "Enterprise_Value", single: () => "=SUM(F25:J25)+C27/(1+WACC)^5" },
    { key: "eq", label: "Equity value", unit: "$mm", fmt: FMT.mm, name: "Equity_Value", single: () => "=C28-Net_Debt" },
    { key: "px", label: "Implied share price", unit: "$", fmt: FMT.usd, total: true, name: "Share_Price", single: () => "=C29/Diluted_Shares" },
    { key: "npvCheck", label: "Check: NPV() of UFCF", unit: "$mm", fmt: FMT.mm, single: () => "=NPV(WACC,F24:J24)" },
  ];
  const defs: SheetDef[] = [{ key: "DCF", name: "DCF", histCols: [], rows }];
  return new ModelBuilder(defs);
}

export function northfieldExpected() {
  const N = NORTHFIELD;
  let rev = N.baseRevenue;
  let nwcPrev = rev * N.nwc;
  const ufcf: number[] = [];
  for (let i = 0; i < 5; i++) {
    rev = rev * (1 + N.growth[i]);
    const ebitda = rev * N.ebitdaMargin[i];
    const da = rev * N.da;
    const nopat = (ebitda - da) * (1 - N.tax);
    const nwc = rev * N.nwc;
    ufcf.push(nopat + da - rev * N.capex - (nwc - nwcPrev));
    nwcPrev = nwc;
  }
  const pv = ufcf.reduce((s, x, t) => s + x / Math.pow(1 + N.wacc, t + 1), 0);
  const tv = (ufcf[4] * (1 + N.tg)) / (N.wacc - N.tg);
  const ev = pv + tv / Math.pow(1 + N.wacc, 5);
  return { ufcf, ev, equity: ev - N.netDebt, price: (ev - N.netDebt) / N.shares };
}

/** Three statement model: fictional company, assumptions drive IS → CF → BS with balance check. */
export function threeStatementWorkbook(): ModelBuilder {
  const rows: RowDef[] = [
    { type: "title", label: "Northfield Components Corp. (fictional) — Three-Statement Model" },
    { type: "subtitle", label: "SYNTHETIC data. $ in millions. Blue = input, black = formula." },
    { type: "blank" },
    { type: "header", label: "Line item", cells: { E: "FY2025A" } },
    { type: "section", label: "Assumptions" },
    { key: "g", label: "Revenue growth", unit: "%", fmt: FMT.pct, proj: (c) => [0.06, 0.055, 0.05, 0.045, 0.04][c.i] },
    { key: "gm", label: "Gross margin", unit: "%", fmt: FMT.pct, proj: () => 0.34 },
    { key: "sga", label: "SG&A (% of revenue)", unit: "%", fmt: FMT.pct, proj: () => 0.155 },
    { key: "da", label: "D&A (% of revenue)", unit: "%", fmt: FMT.pct, proj: () => 0.038 },
    { key: "cx", label: "Capex (% of revenue)", unit: "%", fmt: FMT.pct, proj: () => 0.045 },
    { key: "dso", label: "Days sales outstanding", unit: "days", fmt: FMT.num1, proj: () => 52 },
    { key: "dio", label: "Days inventory (of COGS)", unit: "days", fmt: FMT.num1, proj: () => 68 },
    { key: "dpo", label: "Days payable (of COGS)", unit: "days", fmt: FMT.num1, proj: () => 45 },
    { key: "tax", label: "Tax rate", unit: "%", fmt: FMT.pct, proj: () => 0.25 },
    { key: "ir", label: "Interest rate on debt", unit: "%", fmt: FMT.pct2, proj: () => 0.065 },
    { key: "rep", label: "Debt repayment", unit: "$mm", fmt: FMT.mm, proj: () => 40 },
    { key: "div", label: "Dividends", unit: "$mm", fmt: FMT.mm, proj: () => 35 },
    { type: "section", label: "Income statement" },
    { key: "rev", label: "Revenue", unit: "$mm", fmt: FMT.mm, cells: { E: 1840 }, proj: (c) => `=${c.prev}19*(1+${c.col}6)` },
    { key: "cogs", label: "Cost of goods sold", unit: "$mm", fmt: FMT.mm, cells: { E: 1214.4 }, proj: (c) => `=${c.col}19*(1-${c.col}7)` },
    { key: "gp", label: "Gross profit", unit: "$mm", fmt: FMT.mm, total: true, cells: { E: "=E19-E20" }, proj: (c) => `=${c.col}19-${c.col}20` },
    { key: "sgaA", label: "SG&A", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}19*${c.col}8` },
    { key: "daA", label: "D&A", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}19*${c.col}9` },
    { key: "ebit", label: "EBIT", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=${c.col}21-${c.col}22-${c.col}23` },
    { key: "int", label: "Interest expense", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.prev}44*${c.col}15` },
    { key: "ebt", label: "Pretax income", unit: "$mm", fmt: FMT.mm, proj: (c) => `=${c.col}24-${c.col}25` },
    { key: "taxA", label: "Taxes", unit: "$mm", fmt: FMT.mm, proj: (c) => `=MAX(0,${c.col}26)*${c.col}14` },
    { key: "ni", label: "Net income", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=${c.col}26-${c.col}27` },
    { type: "section", label: "Cash flow statement" },
    { key: "cfo", label: "Cash flow from operations", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=${c.col}28+${c.col}23-((${c.col}38+${c.col}39-${c.col}43)-(${c.prev}38+${c.prev}39-${c.prev}43))` },
    { key: "capexA", label: "Capital expenditures", unit: "$mm", fmt: FMT.mm, proj: (c) => `=-${c.col}19*${c.col}10` },
    { key: "repA", label: "Debt repayment", unit: "$mm", fmt: FMT.mm, proj: (c) => `=-MIN(${c.col}16,${c.prev}44)` },
    { key: "divA", label: "Dividends", unit: "$mm", fmt: FMT.mm, proj: (c) => `=-${c.col}17` },
    { key: "net", label: "Net change in cash", unit: "$mm", fmt: FMT.mm, total: true, proj: (c) => `=SUM(${c.col}30:${c.col}33)` },
    { type: "section", label: "Balance sheet" },
    { key: "cash", label: "Cash", unit: "$mm", fmt: FMT.mm, cells: { E: 145 }, proj: (c) => `=${c.prev}36+${c.col}34` },
    { key: "_blank", label: "", unit: "" },
    { key: "ar", label: "Accounts receivable", unit: "$mm", fmt: FMT.mm, cells: { E: 262.2 }, proj: (c) => `=${c.col}19*${c.col}11/365` },
    { key: "inv", label: "Inventory", unit: "$mm", fmt: FMT.mm, cells: { E: 226.2 }, proj: (c) => `=${c.col}20*${c.col}12/365` },
    { key: "ppe", label: "PP&E, net", unit: "$mm", fmt: FMT.mm, cells: { E: 910 }, proj: (c) => `=${c.prev}40-${c.col}31-${c.col}23` },
    { key: "ppe2", label: "", unit: "" },
    { key: "ta", label: "Total assets", unit: "$mm", fmt: FMT.mm, total: true, cells: { E: "=E36+E38+E39+E40" }, proj: (c) => `=${c.col}36+${c.col}38+${c.col}39+${c.col}40` },
    { key: "ap", label: "Accounts payable", unit: "$mm", fmt: FMT.mm, cells: { E: 149.7 }, proj: (c) => `=${c.col}20*${c.col}13/365` },
    { key: "debt", label: "Debt", unit: "$mm", fmt: FMT.mm, cells: { E: 765 }, proj: (c) => `=${c.prev}44+${c.col}32` },
    { key: "eq", label: "Shareholders' equity", unit: "$mm", fmt: FMT.mm, cells: { E: "=E42-E43-E44" }, proj: (c) => `=${c.prev}45+${c.col}28+${c.col}33` },
    { key: "tle", label: "Total liabilities & equity", unit: "$mm", fmt: FMT.mm, total: true, cells: { E: "=E43+E44+E45" }, proj: (c) => `=${c.col}43+${c.col}44+${c.col}45` },
    { key: "chk", label: "Balance check (should be zero)", unit: "$mm", fmt: FMT.mm, cells: { E: "=ROUND(E42-E46,3)" }, proj: (c) => `=ROUND(${c.col}42-${c.col}46,3)` },
  ];
  return new ModelBuilder([{ key: "M", name: "Model", histCols: [], rows }]);
}

/** Trading comps for fictional software companies. */
export function compsWorkbook(): ModelBuilder {
  const peers = [
    ["Arcadia Cloud Systems (fictional)", "SYN.ARC", 84.2, 312, -1200, 4150, 980, 1120, 2.95],
    ["Brightwave Analytics (fictional)", "SYN.BRW", 46.8, 205, 450, 2210, 420, 505, 1.62],
    ["Cobalt Ledger Inc. (fictional)", "SYN.COB", 128.5, 96, -350, 2980, 790, 860, 4.4],
    ["Delta Harbor Software (fictional)", "SYN.DHS", 31.1, 410, 1800, 3620, 610, 690, 0.98],
    ["Evergreen Data Co. (fictional)", "SYN.EVG", 59.9, 180, 120, 1860, 455, 520, 2.2],
    ["Foxglove Systems (fictional)", "SYN.FOX", 22.4, 520, 900, 2740, 380, 430, 0.71],
  ] as const;
  const rows: RowDef[] = [
    { type: "title", label: "Trading Comparables — Vertical Software (fictional peer set)" },
    { type: "subtitle", label: "SYNTHETIC market data. $ in millions except per share. Forward estimates are analyst-entered, not consensus." },
    { type: "blank" },
    {
      type: "header",
      label: "Company",
      unit: "Ticker",
      cells: { C: "Price ($)", D: "Dil. shares", E: "Market cap", F: "Net debt", G: "EV", H: "LTM revenue", I: "LTM EBITDA", J: "NTM EBITDA", K: "NTM EPS", L: "EV/Revenue", M: "EV/LTM EBITDA", N: "EV/NTM EBITDA", O: "NTM P/E", P: "Include (1/0)" },
    },
    ...peers.map((p, i): RowDef => {
      const n = 5 + i;
      return {
        key: `p${i}`,
        label: p[0],
        cells: { B: p[1], C: p[2], D: p[3], E: `=C${n}*D${n}`, F: p[4], G: `=E${n}+F${n}`, H: p[5], I: p[6], J: p[7], K: p[8], L: `=G${n}/H${n}`, M: `=G${n}/I${n}`, N: `=G${n}/J${n}`, O: `=C${n}/K${n}`, P: 1 },
        cellFmt: { C: FMT.usd, D: FMT.num1, E: FMT.mm, F: FMT.mm, G: FMT.mm, H: FMT.mm, I: FMT.mm, J: FMT.mm, K: FMT.usd, L: FMT.x, M: FMT.x, N: FMT.x, O: FMT.x, P: "0" },
      };
    }),
    { type: "blank" },
    { key: "mean", label: "Mean (included peers)", bold: true, cells: Object.fromEntries(["L", "M", "N", "O"].map((c) => [c, `=AVERAGEIF($P$5:$P$10,1,${c}5:${c}10)`])), cellFmt: { L: FMT.x, M: FMT.x, N: FMT.x, O: FMT.x } },
    { key: "median", label: "Median (all peers)", bold: true, cells: Object.fromEntries(["L", "M", "N", "O"].map((c) => [c, `=MEDIAN(${c}5:${c}10)`])), cellFmt: { L: FMT.x, M: FMT.x, N: FMT.x, O: FMT.x } },
    { key: "count", label: "Peers included", bold: true, cells: { L: "=SUM(P5:P10)", M: '=COUNTIF(P5:P10,">0")' }, cellFmt: { L: "0", M: "0" } },
    { key: "wtd", label: "Market-cap weighted EV/NTM EBITDA", bold: true, cells: { N: "=SUMPRODUCT(E5:E10,N5:N10,P5:P10)/SUMIFS(E5:E10,P5:P10,1)" }, cellFmt: { N: FMT.x } },
  ];
  return new ModelBuilder([{ key: "CO", name: "Comps", histCols: [], projCols: [], freeze: { x: 2, y: 4 }, widths: { A: 38, B: 10, C: 10, D: 10, E: 11, F: 10, G: 11, H: 10, I: 10, J: 10, K: 10, L: 10, M: 11, N: 11, O: 10, P: 10 }, rows }]);
}

/** Three-case scenario workbook with CHOOSE / INDEX selectors and parallel case calculations. */
export function scenarioWorkbook(): ModelBuilder {
  const cases = { growth: [0.02, 0.05, 0.08], margin: [0.16, 0.19, 0.21], multiple: [8.0, 9.5, 11.0] };
  const rows: RowDef[] = [
    { type: "title", label: "Scenario Analysis — Northfield Components (fictional)" },
    { type: "subtitle", label: "SYNTHETIC data. Each case is calculated in parallel; the selector chooses the active case." },
    { type: "blank" },
    { type: "header", label: "Input", unit: "Units", cells: { C: "Bear", D: "Base", E: "Bull", F: "Active" } },
    { key: "sel", label: "Selected case (1-3)", unit: "#", cells: { F: 2 }, cellFmt: { F: "0" }, name: undefined },
    { key: "g", label: "Annual revenue growth (FY2026E–FY2030E)", unit: "%", fmt: FMT.pct, cells: { C: cases.growth[0], D: cases.growth[1], E: cases.growth[2], F: "=INDEX(C6:E6,$F$5)" } },
    { key: "m", label: "FY2030E EBITDA margin", unit: "%", fmt: FMT.pct, cells: { C: cases.margin[0], D: cases.margin[1], E: cases.margin[2], F: "=INDEX(C7:E7,$F$5)" } },
    { key: "x", label: "Exit EV / EBITDA multiple", unit: "x", fmt: FMT.x, cells: { C: cases.multiple[0], D: cases.multiple[1], E: cases.multiple[2], F: "=CHOOSE($F$5,C8,D8,E8)" } },
    { key: "base", label: "FY2025A revenue", unit: "$mm", fmt: FMT.mm, cells: { C: 1840 } },
    { key: "nd", label: "Net debt", unit: "$mm", fmt: FMT.mm, cells: { C: 620 } },
    { key: "sh", label: "Diluted shares", unit: "mm", fmt: FMT.num2, cells: { C: 74.5 } },
    { key: "px0", label: "Current share price (illustrative)", unit: "$", fmt: FMT.usd, cells: { C: 31.0 } },
    { type: "section", label: "Outputs by case" },
    { key: "rev", label: "FY2030E revenue", unit: "$mm", fmt: FMT.mm, cells: { C: "=$C$9*(1+C6)^5", D: "=$C$9*(1+D6)^5", E: "=$C$9*(1+E6)^5", F: "=INDEX(C14:E14,$F$5)" } },
    { key: "ebitda", label: "FY2030E EBITDA", unit: "$mm", fmt: FMT.mm, cells: { C: "=C14*C7", D: "=D14*D7", E: "=E14*E7", F: "=INDEX(C15:E15,$F$5)" } },
    { key: "ev", label: "Exit enterprise value (FY2030E)", unit: "$mm", fmt: FMT.mm, cells: { C: "=C15*C8", D: "=D15*D8", E: "=E15*E8", F: "=INDEX(C16:E16,$F$5)" } },
    { key: "eq", label: "Exit equity value (constant net debt)", unit: "$mm", fmt: FMT.mm, cells: { C: "=C16-$C$10", D: "=D16-$C$10", E: "=E16-$C$10", F: "=INDEX(C17:E17,$F$5)" } },
    { key: "px", label: "Implied FY2030E share price", unit: "$", fmt: FMT.usd, total: true, cells: { C: "=C17/$C$11", D: "=D17/$C$11", E: "=E17/$C$11", F: "=INDEX(C18:E18,$F$5)" } },
    { key: "irr", label: "Implied annualised price return (5 years)", unit: "%", fmt: FMT.pct, cells: { C: "=(C18/$C$12)^(1/5)-1", D: "=(D18/$C$12)^(1/5)-1", E: "=(E18/$C$12)^(1/5)-1", F: "=INDEX(C19:E19,$F$5)" } },
    { key: "irr2", label: "Check: IRR of price path (base case)", unit: "%", fmt: FMT.pct, cells: { D: "=IRR(C22:H22)" } },
    { type: "blank" },
    { key: "cf", label: "Base case price path (buy at t0, sell at t5)", unit: "$", fmt: FMT.usd, cells: { C: "=-C12", D: 0, E: 0, F: 0, G: 0, H: "=D18" } },
  ];
  return new ModelBuilder([{ key: "S", name: "Scenarios", histCols: [], projCols: [], widths: { A: 46, B: 10, C: 12, D: 12, E: 12, F: 12, G: 12, H: 12 }, rows }]);
}
