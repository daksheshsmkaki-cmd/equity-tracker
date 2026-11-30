/**
 * Deterministic financial calculations. Every function is pure and returns `null` rather than
 * a fabricated number when an input is missing — unavailable data is never treated as zero.
 */

export type Maybe = number | null | undefined;

const ok = (...xs: Maybe[]): boolean => xs.every((x) => typeof x === "number" && Number.isFinite(x));

export function growth(current: Maybe, prior: Maybe): number | null {
  if (!ok(current, prior) || prior === 0) return null;
  return (current as number) / (prior as number) - 1;
}

export function cagr(start: Maybe, end: Maybe, years: number): number | null {
  if (!ok(start, end) || years <= 0 || (start as number) <= 0 || (end as number) <= 0) return null;
  return Math.pow((end as number) / (start as number), 1 / years) - 1;
}

export function margin(numerator: Maybe, revenue: Maybe): number | null {
  if (!ok(numerator, revenue) || revenue === 0) return null;
  return (numerator as number) / (revenue as number);
}

export function pctChange(from: Maybe, to: Maybe): number | null {
  if (!ok(from, to) || from === 0) return null;
  return ((to as number) - (from as number)) / Math.abs(from as number);
}

/** Difference between two rates expressed in basis points. */
export function bpsChange(fromRate: Maybe, toRate: Maybe): number | null {
  if (!ok(fromRate, toRate)) return null;
  return ((toRate as number) - (fromRate as number)) * 10000;
}

export function annualizedReturn(totalReturn: Maybe, days: number): number | null {
  if (!ok(totalReturn) || days <= 0 || (totalReturn as number) <= -1) return null;
  return Math.pow(1 + (totalReturn as number), 365 / days) - 1;
}

export function priceReturn(entry: Maybe, exit: Maybe): number | null {
  return pctChange(entry, exit);
}

/** Total return including dividends received per share (not reinvested). */
export function totalReturn(entry: Maybe, exit: Maybe, dividends: Maybe): number | null {
  if (!ok(entry, exit, dividends) || entry === 0) return null;
  return ((exit as number) + (dividends as number)) / (entry as number) - 1;
}

export function presentValue(cashFlow: number, rate: number, period: number): number {
  return cashFlow / Math.pow(1 + rate, period);
}

export function capm(riskFree: number, beta: number, equityRiskPremium: number): number {
  return riskFree + beta * equityRiskPremium;
}

export interface WaccInputs {
  equityValue: number;
  debtValue: number;
  costOfEquity: number;
  preTaxCostOfDebt: number;
  taxRate: number;
}

export function wacc(i: WaccInputs): number | null {
  const total = i.equityValue + i.debtValue;
  if (total <= 0) return null;
  return (i.equityValue / total) * i.costOfEquity + (i.debtValue / total) * i.preTaxCostOfDebt * (1 - i.taxRate);
}

export interface FcffInputs {
  ebit: number;
  taxRate: number;
  dAndA: number;
  capex: number; // positive number = cash outflow
  changeInNwc: number; // positive number = investment (cash outflow)
}

export function fcff(i: FcffInputs): number {
  return i.ebit * (1 - i.taxRate) + i.dAndA - i.capex - i.changeInNwc;
}

export class ValuationInputError extends Error {}

export interface DcfInputs {
  fcff: number[];
  wacc: number;
  method: "perpetuity" | "exit_multiple";
  terminalGrowth?: number;
  exitMultiple?: number;
  terminalEbitda?: number;
  midYear?: boolean;
  netDebt: number; // debt + preferred + minorities - cash
  dilutedShares: number;
}

export interface DcfResult {
  discountFactors: number[];
  pvFcff: number[];
  sumPvFcff: number;
  terminalValue: number;
  pvTerminalValue: number;
  enterpriseValue: number;
  equityValue: number;
  perShare: number;
  terminalShareOfEv: number;
  impliedExitMultiple: number | null;
  impliedPerpetuityGrowth: number | null;
}

export function validateDcf(i: DcfInputs): string[] {
  const errs: string[] = [];
  if (!i.fcff.length) errs.push("At least one forecast cash flow is required");
  if (!(i.wacc > -1)) errs.push("WACC must be greater than -100%");
  if (i.method === "perpetuity") {
    if (i.terminalGrowth === undefined) errs.push("Terminal growth is required for the perpetuity method");
    else if (i.wacc <= i.terminalGrowth) errs.push("WACC must exceed terminal growth for a perpetuity-growth DCF");
  } else {
    if (i.exitMultiple === undefined || i.terminalEbitda === undefined) errs.push("Exit multiple and terminal EBITDA are required");
  }
  if (!(i.dilutedShares > 0)) errs.push("Diluted shares must be positive");
  return errs;
}

export function dcf(i: DcfInputs): DcfResult {
  const errs = validateDcf(i);
  if (errs.length) throw new ValuationInputError(errs.join("; "));
  const n = i.fcff.length;
  const discountFactors = i.fcff.map((_, t) => 1 / Math.pow(1 + i.wacc, t + 1 - (i.midYear ? 0.5 : 0)));
  const pvFcff = i.fcff.map((cf, t) => cf * discountFactors[t]);
  const sumPvFcff = pvFcff.reduce((a, b) => a + b, 0);
  const last = i.fcff[n - 1];
  const terminalValue =
    i.method === "perpetuity"
      ? (last * (1 + i.terminalGrowth!)) / (i.wacc - i.terminalGrowth!)
      : i.exitMultiple! * i.terminalEbitda!;
  // terminal value is discounted from the end of the final year
  const pvTerminalValue = terminalValue / Math.pow(1 + i.wacc, n);
  const enterpriseValue = sumPvFcff + pvTerminalValue;
  const equityValue = enterpriseValue - i.netDebt;
  return {
    discountFactors,
    pvFcff,
    sumPvFcff,
    terminalValue,
    pvTerminalValue,
    enterpriseValue,
    equityValue,
    perShare: equityValue / i.dilutedShares,
    terminalShareOfEv: enterpriseValue !== 0 ? pvTerminalValue / enterpriseValue : 0,
    impliedExitMultiple: i.terminalEbitda ? terminalValue / i.terminalEbitda : null,
    impliedPerpetuityGrowth:
      i.method === "exit_multiple" && terminalValue + last !== 0 ? (terminalValue * i.wacc - last) / (terminalValue + last) : null,
  };
}

export interface BridgeInputs {
  enterpriseValue: number;
  cash: number;
  totalDebt: number;
  preferred?: number;
  minorityInterest?: number;
  investments?: number;
  dilutedShares: number;
}

export function enterpriseToEquity(b: BridgeInputs) {
  const netDebt = b.totalDebt + (b.preferred ?? 0) + (b.minorityInterest ?? 0) - b.cash - (b.investments ?? 0);
  const equityValue = b.enterpriseValue - netDebt;
  return { netDebt, equityValue, perShare: b.dilutedShares > 0 ? equityValue / b.dilutedShares : null };
}

export function equityToEnterprise(marketCap: number, totalDebt: number, cash: number, minority = 0, preferred = 0) {
  return marketCap + totalDebt + minority + preferred - cash;
}

export function impliedUpside(target: Maybe, price: Maybe): number | null {
  return pctChange(price, target);
}

export function multiple(numerator: Maybe, denominator: Maybe): number | null {
  if (!ok(numerator, denominator) || (denominator as number) <= 0) return null; // negative denominators are not meaningful (NM)
  return (numerator as number) / (denominator as number);
}

/** Reverse DCF: perpetuity growth implied by current enterprise value. */
export function reverseDcfGrowth(enterpriseValue: number, fcffs: number[], waccRate: number): number | null {
  const n = fcffs.length;
  const pv = fcffs.reduce((s, cf, t) => s + cf / Math.pow(1 + waccRate, t + 1), 0);
  const pvTv = enterpriseValue - pv;
  if (pvTv <= 0) return null;
  const tv = pvTv * Math.pow(1 + waccRate, n);
  const last = fcffs[n - 1];
  const g = (tv * waccRate - last) / (tv + last);
  return g < waccRate ? g : null;
}

// ---------- statistics ----------
export function stats(values: Maybe[], opts: { excludeOutliers?: boolean; weights?: number[] } = {}) {
  let xs = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const excluded: number[] = [];
  if (opts.excludeOutliers && xs.length >= 4) {
    const s = [...xs].sort((a, b) => a - b);
    const q = (p: number) => {
      const idx = (s.length - 1) * p;
      const lo = Math.floor(idx);
      return s[lo] + (s[Math.ceil(idx)] - s[lo]) * (idx - lo);
    };
    const q1 = q(0.25);
    const q3 = q(0.75);
    const iqr = q3 - q1;
    xs = xs.filter((x) => {
      const keep = x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr;
      if (!keep) excluded.push(x);
      return keep;
    });
  }
  if (!xs.length) return { n: 0, mean: null, median: null, min: null, max: null, weightedMean: null, excluded };
  const sorted = [...xs].sort((a, b) => a - b);
  const m = Math.floor(sorted.length / 2);
  let weightedMean: number | null = null;
  if (opts.weights && opts.weights.length === values.length) {
    let sw = 0;
    let swx = 0;
    values.forEach((v, i) => {
      if (typeof v === "number" && Number.isFinite(v) && !excluded.includes(v)) {
        sw += opts.weights![i];
        swx += opts.weights![i] * v;
      }
    });
    weightedMean = sw > 0 ? swx / sw : null;
  }
  return {
    n: xs.length,
    mean: xs.reduce((a, b) => a + b, 0) / xs.length,
    median: sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    weightedMean,
    excluded,
  };
}

// ---------- sensitivity & attribution ----------
export interface SensitivityGrid {
  rowValues: number[];
  colValues: number[];
  cells: (number | null)[][];
  base: number | null;
  baseRow: number;
  baseCol: number;
}

/** Build a 2-D grid by calling a deterministic evaluator for every (row, col) combination. */
export function sensitivityGrid(
  rowValues: number[],
  colValues: number[],
  evaluator: (rowValue: number, colValue: number) => number | null,
  base: { row: number; col: number },
): SensitivityGrid {
  const cells = rowValues.map((r) => colValues.map((c) => evaluator(r, c)));
  const nearest = (arr: number[], v: number) => arr.reduce((bi, x, i) => (Math.abs(x - v) < Math.abs(arr[bi] - v) ? i : bi), 0);
  const baseRow = nearest(rowValues, base.row);
  const baseCol = nearest(colValues, base.col);
  return { rowValues, colValues, cells, base: cells[baseRow]?.[baseCol] ?? null, baseRow, baseCol };
}

export function steps(center: number, step: number, count: number): number[] {
  const half = Math.floor(count / 2);
  return Array.from({ length: count }, (_, i) => Number((center + (i - half) * step).toPrecision(12)));
}

export interface BridgeStep {
  id: string;
  label: string;
  from: number;
  to: number;
  outputBefore: number | null;
  outputAfter: number | null;
  delta: number | null;
}

/**
 * Sequential valuation bridge. Changes are applied cumulatively in the given order; the attribution
 * of each step depends on that order whenever assumptions interact (disclosed in the UI).
 */
export function sequentialBridge(
  changes: { id: string; label: string; from: number; to: number }[],
  evaluate: (applied: Record<string, number>) => number | null,
): { start: number | null; end: number | null; steps: BridgeStep[]; residual: number | null } {
  const applied: Record<string, number> = {};
  const start = evaluate({});
  let prev = start;
  const out: BridgeStep[] = [];
  for (const c of changes) {
    applied[c.id] = c.to;
    const after = evaluate({ ...applied });
    out.push({ ...c, outputBefore: prev, outputAfter: after, delta: prev !== null && after !== null ? after - prev : null });
    prev = after;
  }
  const end = prev;
  const sum = out.reduce((s, x) => (x.delta === null || s === null ? null : s + x.delta), 0 as number | null);
  const residual = start !== null && end !== null && sum !== null ? end - start - sum : null;
  return { start, end, steps: out, residual };
}

export function forecastError(forecast: Maybe, actual: Maybe) {
  if (!ok(forecast, actual)) return { absolute: null, percent: null };
  return {
    absolute: (actual as number) - (forecast as number),
    percent: forecast === 0 ? null : ((actual as number) - (forecast as number)) / Math.abs(forecast as number),
  };
}
