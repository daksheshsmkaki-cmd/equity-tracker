import type { WorkbookEngine } from "./engine";
import { isPercentFormat } from "./format";
import { parseA1, toA1, type Scalar } from "./formula/types";
import type { SheetModel } from "./model";

export type AssumptionCategory =
  | "revenue_growth"
  | "volume"
  | "pricing"
  | "margin"
  | "cost"
  | "tax_rate"
  | "capex"
  | "d_and_a"
  | "working_capital"
  | "interest_rate"
  | "wacc"
  | "cost_of_capital"
  | "terminal_growth"
  | "exit_multiple"
  | "debt"
  | "cash"
  | "shares"
  | "share_price"
  | "operating_kpi"
  | "scenario_selector"
  | "other";

export type ValueType = "percent" | "multiple" | "currency" | "number" | "integer";

export interface DetectedAssumption {
  key: string;
  sheet: string;
  addr: string;
  label: string;
  period?: string;
  category: AssumptionCategory;
  valueType: ValueType;
  original: number;
  numFmt: string;
  confidence: number;
  reasons: string[];
  isHistorical: boolean;
  namedRange?: string;
  dependentsCount: number;
  min: number;
  max: number;
  step: number;
}

export type OutputCategory =
  | "share_price"
  | "equity_value"
  | "enterprise_value"
  | "upside"
  | "revenue"
  | "ebitda"
  | "ebit"
  | "net_income"
  | "eps"
  | "fcf"
  | "net_debt"
  | "margin"
  | "irr"
  | "other";

export interface DetectedOutput {
  key: string;
  sheet: string;
  addr: string;
  label: string;
  period?: string;
  category: OutputCategory;
  namedRange?: string;
  numFmt: string;
  score: number;
}

export interface DetectedSeries {
  id: string;
  label: string;
  sheet: string;
  row: number;
  category: OutputCategory;
  points: { period: string; key: string; projected: boolean }[];
}

const CATEGORY_RULES: { re: RegExp; cat: AssumptionCategory }[] = [
  { re: /scenario|case selector|active case|^case$/i, cat: "scenario_selector" },
  { re: /terminal.*growth|perpetuity|long[- ]term growth|\bltg\b/i, cat: "terminal_growth" },
  { re: /\bwacc\b|weighted average cost|discount rate/i, cat: "wacc" },
  { re: /cost of (equity|debt)|risk[- ]free|beta|equity risk premium|\berp\b|pre-tax cost/i, cat: "cost_of_capital" },
  { re: /exit multiple|terminal multiple|ev\s*\/\s*ebitda.*(exit|terminal)|exit ev/i, cat: "exit_multiple" },
  { re: /tax rate|effective tax/i, cat: "tax_rate" },
  { re: /capex|capital expenditure|maintenance capex|growth capex|capex per/i, cat: "capex" },
  { re: /d&a|depreciation|amortization/i, cat: "d_and_a" },
  { re: /\bdso\b|\bdpo\b|\bdio\b|days sales|days payable|days inventory|working capital|receivable days|collection period/i, cat: "working_capital" },
  { re: /interest rate|coupon|sofr|spread|cost of borrowing/i, cat: "interest_rate" },
  { re: /margin/i, cat: "margin" },
  { re: /visit|admission|patient|facilit|bed|occupancy|census|encounter|inpatient|outpatient|same[- ]facility|payer mix|reimburse|collection rate|fte|staff/i, cat: "operating_kpi" },
  { re: /growth|cagr|% change|increase/i, cat: "revenue_growth" },
  { re: /volume|units|customers|subscribers|stores|store count/i, cat: "volume" },
  { re: /price|pricing|rate per|revenue per|asp|arpu|yield/i, cat: "pricing" },
  { re: /cost|expense|wage|salary|sg&a|opex|labor|% of revenue|% of sales/i, cat: "cost" },
  { re: /diluted shares|shares outstanding|share count/i, cat: "shares" },
  { re: /current share price|share price|stock price/i, cat: "share_price" },
  { re: /\bdebt\b|term loan|notes|revolver|borrowing/i, cat: "debt" },
  { re: /\bcash\b/i, cat: "cash" },
];

const OUTPUT_RULES: { re: RegExp; cat: OutputCategory; weight: number }[] = [
  { re: /implied (share|stock) price|price target|value per share|implied price|target price|intrinsic value per share/i, cat: "share_price", weight: 10 },
  { re: /implied equity value|equity value/i, cat: "equity_value", weight: 8 },
  { re: /implied enterprise value|enterprise value|\btev\b/i, cat: "enterprise_value", weight: 7 },
  { re: /upside|downside|implied return/i, cat: "upside", weight: 7 },
  { re: /\birr\b|moic/i, cat: "irr", weight: 5 },
  { re: /ebitda margin|gross margin|operating margin|net margin|fcf margin/i, cat: "margin", weight: 3 },
  { re: /^(adj\.?\s*)?ebitda$|^ebitda\b(?!.*margin)/i, cat: "ebitda", weight: 5 },
  { re: /^ebit\b|operating income/i, cat: "ebit", weight: 3 },
  { re: /(total |net )?revenue$|^revenue|net sales|total sales/i, cat: "revenue", weight: 5 },
  { re: /diluted eps|earnings per share|^eps/i, cat: "eps", weight: 5 },
  { re: /unlevered free cash flow|free cash flow|\bfcff\b|\bufcf\b|\bfcf\b/i, cat: "fcf", weight: 5 },
  { re: /net income/i, cat: "net_income", weight: 3 },
  { re: /net debt/i, cat: "net_debt", weight: 3 },
];

const PERIOD_RE = /^(?:FY|CY)?\s?'?(\d{2}|\d{4})\s?([AEPBF]|E\b|A\b)?$|^(?:Q[1-4]|H[12])\s?'?\d{2,4}[AE]?$|^(?:FY|CY)\s?\d{2,4}\s?[AE]?$/i;

function isPeriodValue(v: Scalar): boolean {
  if (typeof v === "number") return Number.isInteger(v) && v >= 1990 && v <= 2100;
  if (typeof v === "string") return PERIOD_RE.test(v.trim()) || /^(19|20)\d{2}[AEPF]$/i.test(v.trim());
  return false;
}

function periodText(v: Scalar): string {
  return typeof v === "number" ? String(v) : String(v).trim();
}

export function isHistoricalPeriod(p: string | undefined, sheetName: string): boolean {
  if (/hist/i.test(sheetName)) return true;
  if (!p) return false;
  return /\d\s?A$|actual|hist/i.test(p);
}

const UNIT_RE = /^\(?\s*(\$|usd|eur|gbp)?\s*(mm|m|bn|b|k|000s?|\$000s|thousands|millions|billions)?\s*\)?$|^\(?(x|%|#|days|yrs|years|mm|\$mm|\$m|\$bn|\$000s|000s|\$|usd|units?|count)\)?$/i;
export const isUnitText = (s: string) => s.trim().length <= 10 && UNIT_RE.test(s.trim());

export function labelFor(sheet: SheetModel, row: number, col: number): string {
  for (let c = col - 1; c >= 1; c--) {
    const v = sheet.cells.get(toA1(row, c))?.v;
    if (typeof v === "string" && v.trim() && !isPeriodValue(v) && !/^[%x$#()\s-]+$/.test(v.trim()) && !isUnitText(v)) return v.trim();
  }
  return "";
}

/** True when a row holds a single value (assumption/output row) rather than a period series. */
export function isSingleValueRow(sheet: SheetModel, row: number): boolean {
  let n = 0;
  for (let c = 2; c <= sheet.maxCol; c++) {
    const cell = sheet.cells.get(toA1(row, c));
    if (cell && (cell.f || typeof cell.v === "number")) n++;
    if (n > 1) return false;
  }
  return true;
}

export function unitFor(sheet: SheetModel, row: number, col: number): string | undefined {
  // look for a short unit string between the label and the value, e.g. "($mm)", "%", "x"
  for (let c = col - 1; c >= 1; c--) {
    const v = sheet.cells.get(toA1(row, c))?.v;
    if (typeof v === "string" && /^\(?[$%x#]|mm\)|bn\)|000s|days|\$ ?m/i.test(v.trim()) && v.length < 14) return v.trim();
  }
  return undefined;
}

export function periodFor(sheet: SheetModel, row: number, col: number): string | undefined {
  for (let r = row - 1; r >= 1 && r >= row - 60; r--) {
    const v = sheet.cells.get(toA1(r, col))?.v;
    if (v !== undefined && v !== null && isPeriodValue(v)) return periodText(v);
  }
  return undefined;
}

function categorize(label: string): AssumptionCategory {
  for (const r of CATEGORY_RULES) if (r.re.test(label)) return r.cat;
  return "other";
}

function sliderBounds(value: number, type: ValueType, cat: AssumptionCategory) {
  if (type === "percent") {
    const span = Math.max(0.05, Math.abs(value) * 0.6);
    const min = cat === "tax_rate" || cat === "margin" || cat === "wacc" ? Math.max(0, value - span) : value - span;
    return { min: round(min, 4), max: round(value + span, 4), step: 0.0025 };
  }
  if (type === "multiple") return { min: round(Math.max(0, value * 0.5), 2), max: round(value * 1.5, 2), step: 0.25 };
  if (type === "integer") {
    if (cat === "scenario_selector") return { min: 1, max: 3, step: 1 };
    const span = Math.max(2, Math.round(Math.abs(value) * 0.5));
    return { min: Math.max(0, value - span), max: value + span, step: 1 };
  }
  const span = Math.max(Math.abs(value) * 0.5, 1);
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(Math.abs(value), 1e-9))) - 2);
  return { min: round(value - span, 6), max: round(value + span, 6), step: step > 0 ? step : 0.01 };
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** Map from cell key to defined name (single-cell names only). */
export function namedCells(engine: WorkbookEngine): Map<string, string> {
  const m = new Map<string, string>();
  for (const n of engine.wb.names) {
    if (n.name.startsWith("_xlnm")) continue;
    const k = engine.nameToKey(n.name);
    if (k) m.set(k, n.name);
  }
  return m;
}

export function detectAssumptions(engine: WorkbookEngine): DetectedAssumption[] {
  const named = namedCells(engine);
  const out: DetectedAssumption[] = [];
  for (const sheet of engine.wb.sheets) {
    const inputSheet = /assum|input|driver|scenario|case/i.test(sheet.name);
    for (const [addr, cell] of sheet.cells) {
      if (cell.f || cell.dataTable || typeof cell.v !== "number") continue;
      const key = `${sheet.name}!${addr}`;
      const deps = engine.dependents.get(key)?.size ?? 0;
      if (deps === 0) continue;
      const { row, col } = parseA1(addr);
      if (isPeriodValue(cell.v) && (periodFor(sheet, row, col) === undefined || labelFor(sheet, row, col) === "")) continue;
      const label = labelFor(sheet, row, col);
      const period = isSingleValueRow(sheet, row) ? undefined : periodFor(sheet, row, col);
      const style = engine.wb.styles[cell.s ?? 0] ?? { numFmt: "General" };
      const reasons: string[] = [];
      let score = 0.25;
      const blue = style.fontColor && /^(FF)?0000FF$/i.test(style.fontColor);
      if (blue) {
        score += 0.25;
        reasons.push("Blue hardcode font");
      }
      if (inputSheet) {
        score += 0.2;
        reasons.push(`On input sheet "${sheet.name}"`);
      }
      const category = categorize(label);
      if (category !== "other") {
        score += 0.15;
        reasons.push(`Label "${label}" suggests ${category.replace(/_/g, " ")}`);
      }
      const namedRange = named.get(key);
      if (namedRange) {
        score += 0.15;
        reasons.push(`Named range ${namedRange}`);
      }
      if (deps > 3) {
        score += 0.05;
        reasons.push(`${deps} direct dependents`);
      }
      const historical = isHistoricalPeriod(period, sheet.name) || /actual/i.test(label);
      if (historical) {
        score -= 0.45;
        reasons.push("Historical actual — protected by default");
      }
      if (!label) score -= 0.2;
      let valueType: ValueType = "number";
      if (isPercentFormat(style.numFmt) || (/growth|margin|rate|%|mix|wacc/i.test(label) && Math.abs(cell.v) < 1.5)) valueType = "percent";
      else if (/x"?$|"x"/i.test(style.numFmt) || /multiple/i.test(label)) valueType = "multiple";
      else if (Number.isInteger(cell.v) && (category === "scenario_selector" || /count|number of|openings|facilities|new /i.test(label))) valueType = "integer";
      else if (/\$/.test(style.numFmt)) valueType = "currency";
      const b = sliderBounds(cell.v, valueType, category);
      out.push({
        key,
        sheet: sheet.name,
        addr,
        label: label || `${sheet.name}!${addr}`,
        period,
        category,
        valueType,
        original: cell.v,
        numFmt: style.numFmt,
        confidence: Math.max(0, Math.min(1, round(score, 2))),
        reasons,
        isHistorical: historical,
        namedRange,
        dependentsCount: deps,
        ...b,
      });
    }
  }
  return out.sort((a, b) => b.confidence - a.confidence || a.sheet.localeCompare(b.sheet));
}

export function detectOutputs(engine: WorkbookEngine): DetectedOutput[] {
  const named = namedCells(engine);
  const out: DetectedOutput[] = [];
  for (const sheet of engine.wb.sheets) {
    const outSheet = /output|summary|dcf|valuation|returns|football/i.test(sheet.name);
    for (const [addr, cell] of sheet.cells) {
      if (!cell.f) continue;
      const { row, col } = parseA1(addr);
      const label = labelFor(sheet, row, col);
      const rule = OUTPUT_RULES.find((r) => r.re.test(label));
      const namedRange = named.get(`${sheet.name}!${addr}`);
      if (!rule && !namedRange) continue;
      let score = rule?.weight ?? 2;
      if (outSheet) score += 3;
      if (namedRange) score += 4;
      const period = isSingleValueRow(sheet, row) ? undefined : periodFor(sheet, row, col);
      if (!period) score += 1;
      const style = engine.wb.styles[cell.s ?? 0] ?? { numFmt: "General" };
      out.push({
        key: `${sheet.name}!${addr}`,
        sheet: sheet.name,
        addr,
        label: label || namedRange || addr,
        period,
        category: rule?.cat ?? "other",
        namedRange,
        numFmt: style.numFmt,
        score,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Headline single-value outputs (no period) — share price, equity value, EV, upside. */
export function headlineOutputs(outputs: DetectedOutput[]): DetectedOutput[] {
  const picked: DetectedOutput[] = [];
  for (const cat of ["share_price", "equity_value", "enterprise_value", "upside", "irr"] as OutputCategory[]) {
    const o = outputs.find((x) => x.category === cat && !x.period);
    if (o) picked.push(o);
  }
  return picked;
}

/** Time-series rows (Revenue, EBITDA, FCF, EPS...) on statement / output sheets. */
export function detectSeries(engine: WorkbookEngine): DetectedSeries[] {
  const series: DetectedSeries[] = [];
  const seen = new Set<string>();
  for (const sheet of engine.wb.sheets) {
    if (/hist|cover|source/i.test(sheet.name)) continue;
    const rows = new Map<number, { col: number; addr: string }[]>();
    for (const [addr, cell] of sheet.cells) {
      if (!cell.f && typeof cell.v !== "number") continue;
      const { row, col } = parseA1(addr);
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row)!.push({ col, addr });
    }
    for (const [row, cols] of rows) {
      if (cols.length < 3) continue;
      const label = labelFor(sheet, row, cols[0].col + 1);
      const rule = OUTPUT_RULES.find((r) => r.re.test(label) && r.weight <= 5 && r.cat !== "irr");
      if (!rule) continue;
      if (rule.cat !== "margin" && /growth|\bper\b|\/|%|change|margin/i.test(label)) continue;
      const points = cols
        .sort((a, b) => a.col - b.col)
        .map((c) => ({ c, period: periodFor(sheet, row, c.col) }))
        .filter((p) => p.period)
        .map((p) => ({ period: p.period!, key: `${sheet.name}!${p.c.addr}`, projected: !isHistoricalPeriod(p.period, sheet.name) }));
      if (points.length < 3) continue;
      const id = `${rule.cat}:${label.toLowerCase()}`;
      if (seen.has(id)) continue;
      seen.add(id);
      let score = 0;
      if (/income|output|summary|p&l|statement|model|dcf/i.test(sheet.name)) score += 2;
      if (/^(net |total )?(revenue|sales)$|^ebitda$|^(diluted )?eps$|^net income$|free cash flow|^ebit$|unlevered free cash flow/i.test(label)) score += 3;
      series.push({ id: `${sheet.name}!${row}`, label, sheet: sheet.name, row, category: rule.cat, points, score } as DetectedSeries & { score: number });
    }
  }
  const pref: OutputCategory[] = ["revenue", "ebitda", "ebit", "net_income", "eps", "fcf", "margin", "net_debt"];
  return series.sort((a, b) => pref.indexOf(a.category) - pref.indexOf(b.category) || ((b as any).score ?? 0) - ((a as any).score ?? 0));
}

export function describeCell(engine: WorkbookEngine, key: string) {
  const i = key.lastIndexOf("!");
  const sheet = engine.sheet(key.slice(0, i));
  if (!sheet) return { label: key, period: undefined };
  const { row, col } = parseA1(key.slice(i + 1));
  return { label: labelFor(sheet, row, col) || key, period: periodFor(sheet, row, col) };
}
