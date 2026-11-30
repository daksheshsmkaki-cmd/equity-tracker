import ExcelJS from "exceljs";
import { dcf, fcff, reverseDcfGrowth, validateDcf } from "./index";

export interface NativeInputs {
  company: string;
  baseRevenue: number;
  growth: number[]; // 5 years
  ebitdaMargin: number[];
  daPct: number;
  capexPct: number;
  nwcPct: number; // NWC as % of revenue
  taxRate: number;
  wacc: number;
  terminalGrowth: number;
  exitMultiple: number;
  netDebt: number;
  dilutedShares: number;
  currentPrice: number | null;
  peerEvEbitda: number | null;
}

export function runNativeModel(i: NativeInputs) {
  const years = i.growth.map((_, t) => t);
  let rev = i.baseRevenue;
  let nwcPrev = i.baseRevenue * i.nwcPct;
  const rows = years.map((t) => {
    rev = rev * (1 + i.growth[t]);
    const ebitda = rev * i.ebitdaMargin[t];
    const da = rev * i.daPct;
    const ebit = ebitda - da;
    const capex = rev * i.capexPct;
    const nwc = rev * i.nwcPct;
    const dNwc = nwc - nwcPrev;
    nwcPrev = nwc;
    return { year: t + 1, revenue: rev, ebitda, da, ebit, capex, dNwc, fcff: fcff({ ebit, taxRate: i.taxRate, dAndA: da, capex, changeInNwc: dNwc }) };
  });
  const flows = rows.map((r) => r.fcff);
  const base = { fcff: flows, wacc: i.wacc, netDebt: i.netDebt, dilutedShares: i.dilutedShares };
  const errors = validateDcf({ ...base, method: "perpetuity", terminalGrowth: i.terminalGrowth });
  const perp = errors.length ? null : dcf({ ...base, method: "perpetuity", terminalGrowth: i.terminalGrowth });
  const exit = dcf({ ...base, method: "exit_multiple", exitMultiple: i.exitMultiple, terminalEbitda: rows.at(-1)!.ebitda });
  const marketEv = i.currentPrice !== null ? i.currentPrice * i.dilutedShares + i.netDebt : null;
  const impliedG = marketEv !== null ? reverseDcfGrowth(marketEv, flows, i.wacc) : null;
  const multiples = i.peerEvEbitda !== null ? (i.peerEvEbitda * rows[0].ebitda - i.netDebt) / i.dilutedShares : null;
  return { rows, perp, exit, errors, marketEv, impliedG, multiples };
}

/** Formula-driven XLSX for the native model (inputs blue, formulas black). */
export async function nativeModelWorkbook(i: NativeInputs): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("DCF", { views: [{ state: "frozen", xSplit: 1, ySplit: 4, showGridLines: false }] });
  const blue = { color: { argb: "FF0000FF" }, name: "Arial", size: 9 };
  const black = { color: { argb: "FF000000" }, name: "Arial", size: 9 };
  ws.getColumn(1).width = 40;
  for (let c = 2; c <= 8; c++) ws.getColumn(c).width = 13;
  ws.getCell("A1").value = `${i.company} — Native DCF (Equity Tracker template)`;
  ws.getCell("A1").font = { bold: true, size: 12, color: { argb: "FF1F3864" } };
  ws.getCell("A2").value = "$ in millions except per share. Blue = input, black = formula.";
  ws.getCell("A2").font = { italic: true, size: 8 };
  const head = ["", "Base", "Year 1", "Year 2", "Year 3", "Year 4", "Year 5"];
  head.forEach((h, k) => {
    const c = ws.getCell(4, k + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9 };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3864" } };
  });
  const cols = ["C", "D", "E", "F", "G"];
  const put = (addr: string, v: number | string, input: boolean, fmt: string) => {
    const c = ws.getCell(addr);
    c.value = typeof v === "string" ? ({ formula: v } as ExcelJS.CellFormulaValue) : v;
    c.font = input ? blue : black;
    c.numFmt = fmt;
  };
  const PCT = "0.0%";
  const MM = '#,##0.0_);(#,##0.0)';
  const label = (r: number, t: string) => (ws.getCell(`A${r}`).value = t);
  label(5, "Revenue growth");
  label(6, "EBITDA margin");
  label(7, "D&A % revenue");
  label(8, "Capex % revenue");
  label(9, "NWC % revenue");
  label(10, "Tax rate");
  cols.forEach((c, t) => {
    put(`${c}5`, i.growth[t], true, PCT);
    put(`${c}6`, i.ebitdaMargin[t], true, PCT);
    put(`${c}7`, i.daPct, true, PCT);
    put(`${c}8`, i.capexPct, true, PCT);
    put(`${c}9`, i.nwcPct, true, PCT);
    put(`${c}10`, i.taxRate, true, PCT);
  });
  label(12, "Revenue");
  put("B12", i.baseRevenue, true, MM);
  label(13, "EBITDA");
  label(14, "D&A");
  label(15, "EBIT");
  label(16, "NOPAT");
  label(17, "Capex");
  label(18, "Net working capital");
  put("B18", "B12*C9", false, MM);
  label(19, "Increase in NWC");
  label(20, "Unlevered free cash flow");
  label(21, "Discount factor");
  label(22, "PV of UFCF");
  cols.forEach((c, t) => {
    const p = t === 0 ? "B" : cols[t - 1];
    put(`${c}12`, `${p}12*(1+${c}5)`, false, MM);
    put(`${c}13`, `${c}12*${c}6`, false, MM);
    put(`${c}14`, `${c}12*${c}7`, false, MM);
    put(`${c}15`, `${c}13-${c}14`, false, MM);
    put(`${c}16`, `${c}15*(1-${c}10)`, false, MM);
    put(`${c}17`, `${c}12*${c}8`, false, MM);
    put(`${c}18`, `${c}12*${c}9`, false, MM);
    put(`${c}19`, `${c}18-${p}18`, false, MM);
    put(`${c}20`, `${c}16+${c}14-${c}17-${c}19`, false, MM);
    put(`${c}21`, `1/(1+$B$25)^${t + 1}`, false, "0.0000");
    put(`${c}22`, `${c}20*${c}21`, false, MM);
  });
  const v: [string, number | string, boolean, string][] = [
    ["WACC", i.wacc, true, "0.00%"],
    ["Terminal growth", i.terminalGrowth, true, "0.00%"],
    ["Exit EV/EBITDA", i.exitMultiple, true, '0.0"x"'],
    ["Net debt", i.netDebt, true, MM],
    ["Diluted shares", i.dilutedShares, true, "#,##0.00"],
    ["Sum of PV", "SUM(C22:G22)", false, MM],
    ["TV — perpetuity", 'IF(B25>B26,G20*(1+B26)/(B25-B26),NA())', false, MM],
    ["EV — perpetuity", "B30+B31*G21", false, MM],
    ["Price — perpetuity", "(B32-B28)/B29", false, "$#,##0.00"],
    ["TV — exit multiple", "G13*B27", false, MM],
    ["EV — exit multiple", "B30+B34*G21", false, MM],
    ["Price — exit multiple", "(B35-B28)/B29", false, "$#,##0.00"],
  ];
  v.forEach(([l, val, inp, fmt], k) => {
    label(25 + k, l);
    put(`B${25 + k}`, val, inp, fmt);
  });
  ws.getCell("A39").value = "Generated by Equity Tracker. Formulas recalculate in Excel (end-of-year discounting; WACC must exceed terminal growth).";
  ws.getCell("A39").font = { italic: true, size: 8 };
  wb.calcProperties.fullCalcOnLoad = true;
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
