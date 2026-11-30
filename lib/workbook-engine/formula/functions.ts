import {
  asMatrix,
  compare,
  flattenAll,
  flattenNumbers,
  makeCriteria,
  toBool,
  toNumber,
  toScalar,
  toText,
} from "./coerce";
import { ExcelError, isError, isRange, type RangeValue, type Scalar, type Value } from "./types";
import { formatValue, serialToDate, dateToSerial } from "../format";

export interface FunctionContext {
  getRange(sheet: string, top: number, left: number, bottom: number, right: number): Scalar[][];
  currentSheet: string;
  currentRow: number;
  currentCol: number;
}

export type ExcelFunction = (args: Value[], ctx: FunctionContext) => Value;

const NA = () => new ExcelError("#N/A");
const VALUE = () => new ExcelError("#VALUE!");
const NUM = () => new ExcelError("#NUM!");
const DIV0 = () => new ExcelError("#DIV/0!");
const REF = () => new ExcelError("#REF!");

function num(v: Value): number | ExcelError {
  return toNumber(v);
}

function numbers(args: Value[]): number[] | ExcelError {
  return flattenNumbers(args);
}

function agg(fn: (xs: number[]) => number | ExcelError): ExcelFunction {
  return (args) => {
    const xs = numbers(args);
    if (isError(xs)) return xs;
    return fn(xs);
  };
}

function round(x: number, digits: number, mode: "half" | "up" | "down"): number {
  const f = Math.pow(10, digits);
  const scaled = Math.abs(x) * f;
  // correct floating-point representation error before rounding
  const s = Number(scaled.toPrecision(15));
  const r = mode === "half" ? Math.round(s) : mode === "up" ? Math.ceil(s) : Math.floor(s);
  return (Math.sign(x) * r) / f + 0; // normalise -0
}

function mathFn(fn: (x: number) => number): ExcelFunction {
  return ([a]) => {
    const x = num(a);
    if (isError(x)) return x;
    const r = fn(x);
    return Number.isFinite(r) ? r : NUM();
  };
}

function pairsForIfs(args: Value[], start: number): { range: Scalar[][]; pred: (v: Scalar) => boolean }[] | ExcelError {
  const out = [];
  for (let i = start; i < args.length; i += 2) {
    const crit = toScalar(args[i + 1] ?? null);
    out.push({ range: asMatrix(args[i]), pred: makeCriteria(crit) });
  }
  const r0 = out[0]?.range;
  for (const p of out) {
    if (p.range.length !== r0.length || p.range[0].length !== r0[0].length) return VALUE();
  }
  return out;
}

function lookupIndex(lookup: Scalar, vector: Scalar[], matchType: number): number {
  if (matchType === 0) {
    const pred = typeof lookup === "string" && /[*?]/.test(lookup) ? makeCriteria(lookup) : null;
    for (let i = 0; i < vector.length; i++) {
      if (pred ? pred(vector[i]) : vector[i] !== null && !isError(vector[i]) && compare(vector[i], lookup) === 0)
        return i;
    }
    return -1;
  }
  // approximate: binary-search semantics reduced to a linear scan (sorted data assumed)
  let best = -1;
  for (let i = 0; i < vector.length; i++) {
    const v = vector[i];
    if (v === null || isError(v)) continue;
    const c = compare(v, lookup);
    if (matchType === 1 ? c <= 0 : c >= 0) best = i;
    else break;
  }
  return best;
}

function irr(values: number[], guess = 0.1): number | ExcelError {
  const npv = (r: number) => values.reduce((s, v, i) => s + v / Math.pow(1 + r, i), 0);
  const d = (r: number) => values.reduce((s, v, i) => s - (i * v) / Math.pow(1 + r, i + 1), 0);
  if (!values.some((v) => v > 0) || !values.some((v) => v < 0)) return NUM();
  let r = guess;
  for (let k = 0; k < 100; k++) {
    const f = npv(r);
    const df = d(r);
    if (Math.abs(f) < 1e-10) return r;
    if (df === 0 || !Number.isFinite(df)) break;
    const nr = r - f / df;
    if (!Number.isFinite(nr) || nr <= -1) break;
    if (Math.abs(nr - r) < 1e-12) return nr;
    r = nr;
  }
  // bisection fallback
  let lo = -0.9999;
  let hi = 10;
  let flo = npv(lo);
  if (flo * npv(hi) > 0) return NUM();
  for (let k = 0; k < 300; k++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-10) return mid;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

function xnpv(rate: number, values: number[], dates: number[]): number {
  const d0 = dates[0];
  return values.reduce((s, v, i) => s + v / Math.pow(1 + rate, (dates[i] - d0) / 365), 0);
}

function xirr(values: number[], dates: number[], guess = 0.1): number | ExcelError {
  if (!values.some((v) => v > 0) || !values.some((v) => v < 0)) return NUM();
  const d0 = dates[0];
  const f = (r: number) => xnpv(r, values, dates);
  const df = (r: number) =>
    values.reduce((s, v, i) => {
      const t = (dates[i] - d0) / 365;
      return s - (t * v) / Math.pow(1 + r, t + 1);
    }, 0);
  let r = guess;
  for (let k = 0; k < 100; k++) {
    const y = f(r);
    if (Math.abs(y) < 1e-9) return r;
    const dy = df(r);
    if (!dy) break;
    const nr = r - y / dy;
    if (!Number.isFinite(nr) || nr <= -1) break;
    if (Math.abs(nr - r) < 1e-12) return nr;
    r = nr;
  }
  let lo = -0.9999;
  let hi = 10;
  let flo = f(lo);
  if (flo * f(hi) > 0) return NUM();
  for (let k = 0; k < 300; k++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.abs(fm) < 1e-9) return mid;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

function excelDate(y: number, m: number, d: number): number {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Math.round(dateToSerial(dt));
}

function datePart(a: Value, part: "y" | "m" | "d"): Value {
  const s = num(a);
  if (isError(s)) return s;
  const d = serialToDate(s);
  return part === "y" ? d.getUTCFullYear() : part === "m" ? d.getUTCMonth() + 1 : d.getUTCDate();
}

function eomonth(start: number, months: number): number {
  const d = serialToDate(start);
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
  return Math.round(dateToSerial(dt));
}

function pairedNumbers(a: Value, b: Value): { x: number[]; y: number[] } | ExcelError {
  const xa = flattenAll([a]);
  const ya = flattenAll([b]);
  if (xa.length !== ya.length) return NA();
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < xa.length; i++) {
    if (isError(xa[i])) return xa[i] as ExcelError;
    if (isError(ya[i])) return ya[i] as ExcelError;
    if (typeof xa[i] === "number" && typeof ya[i] === "number") {
      x.push(xa[i] as number);
      y.push(ya[i] as number);
    }
  }
  return { x, y };
}

function elementwise(a: Value, b: Value, fn: (x: Scalar, y: Scalar) => Scalar): Value {
  const A = asMatrix(a);
  const B = asMatrix(b);
  const rows = Math.max(A.length, B.length);
  const cols = Math.max(A[0].length, B[0].length);
  const out: Scalar[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: Scalar[] = [];
    for (let c = 0; c < cols; c++) {
      const x = A.length === 1 ? A[0][A[0].length === 1 ? 0 : c] : A[r]?.[A[0].length === 1 ? 0 : c];
      const y = B.length === 1 ? B[0][B[0].length === 1 ? 0 : c] : B[r]?.[B[0].length === 1 ? 0 : c];
      row.push(x === undefined || y === undefined ? new ExcelError("#N/A") : fn(x, y));
    }
    out.push(row);
  }
  if (rows === 1 && cols === 1) return out[0][0];
  return { kind: "range", sheet: "", top: 0, left: 0, rows: out } satisfies RangeValue;
}

export { elementwise };

export const FUNCTIONS: Record<string, ExcelFunction> = {
  SUM: agg((xs) => xs.reduce((a, b) => a + b, 0)),
  PRODUCT: agg((xs) => xs.reduce((a, b) => a * b, 1)),
  AVERAGE: agg((xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : DIV0())),
  MIN: agg((xs) => (xs.length ? Math.min(...xs) : 0)),
  MAX: agg((xs) => (xs.length ? Math.max(...xs) : 0)),
  MEDIAN: agg((xs) => {
    if (!xs.length) return NUM();
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }),
  STDEV: agg((xs) => {
    if (xs.length < 2) return DIV0();
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1));
  }),
  "STDEV.S": (a, c) => FUNCTIONS.STDEV(a, c),
  LARGE: ([r, k]) => {
    const xs = numbers([r]);
    const kk = num(k);
    if (isError(xs)) return xs;
    if (isError(kk)) return kk;
    const s = [...xs].sort((a, b) => b - a);
    return kk >= 1 && kk <= s.length ? s[Math.ceil(kk) - 1] : NUM();
  },
  SMALL: ([r, k]) => {
    const xs = numbers([r]);
    const kk = num(k);
    if (isError(xs)) return xs;
    if (isError(kk)) return kk;
    const s = [...xs].sort((a, b) => a - b);
    return kk >= 1 && kk <= s.length ? s[Math.ceil(kk) - 1] : NUM();
  },
  COUNT: (args) => flattenAll(args).filter((v) => typeof v === "number").length,
  COUNTA: (args) => flattenAll(args).filter((v) => v !== null && v !== "").length,
  COUNTBLANK: (args) => flattenAll(args).filter((v) => v === null || v === "").length,
  COUNTIF: ([range, crit]) => {
    const pred = makeCriteria(toScalar(crit));
    return flattenAll([range]).filter(pred).length;
  },
  COUNTIFS: (args) => {
    const pairs = pairsForIfs(args, 0);
    if (isError(pairs)) return pairs;
    let n = 0;
    const R = pairs[0].range;
    for (let r = 0; r < R.length; r++)
      for (let c = 0; c < R[0].length; c++) if (pairs.every((p) => p.pred(p.range[r][c]))) n++;
    return n;
  },
  SUMIF: ([range, crit, sumRange]) => {
    const pred = makeCriteria(toScalar(crit));
    const R = asMatrix(range);
    const S = sumRange === undefined || sumRange === null ? R : asMatrix(sumRange);
    let s = 0;
    for (let r = 0; r < R.length; r++)
      for (let c = 0; c < R[0].length; c++) {
        if (pred(R[r][c])) {
          const v = S[r]?.[c];
          if (typeof v === "number") s += v;
          else if (isError(v)) return v;
        }
      }
    return s;
  },
  SUMIFS: (args) => {
    const S = asMatrix(args[0]);
    const pairs = pairsForIfs(args, 1);
    if (isError(pairs)) return pairs;
    if (pairs[0].range.length !== S.length || pairs[0].range[0].length !== S[0].length) return VALUE();
    let s = 0;
    for (let r = 0; r < S.length; r++)
      for (let c = 0; c < S[0].length; c++)
        if (pairs.every((p) => p.pred(p.range[r][c]))) {
          const v = S[r][c];
          if (typeof v === "number") s += v;
          else if (isError(v)) return v;
        }
    return s;
  },
  AVERAGEIF: ([range, crit, avgRange]) => {
    const pred = makeCriteria(toScalar(crit));
    const R = asMatrix(range);
    const S = avgRange === undefined || avgRange === null ? R : asMatrix(avgRange);
    let s = 0;
    let n = 0;
    for (let r = 0; r < R.length; r++)
      for (let c = 0; c < R[0].length; c++)
        if (pred(R[r][c]) && typeof S[r]?.[c] === "number") {
          s += S[r][c] as number;
          n++;
        }
    return n ? s / n : DIV0();
  },
  AVERAGEIFS: (args) => {
    const S = asMatrix(args[0]);
    const pairs = pairsForIfs(args, 1);
    if (isError(pairs)) return pairs;
    let s = 0;
    let n = 0;
    for (let r = 0; r < S.length; r++)
      for (let c = 0; c < S[0].length; c++)
        if (pairs.every((p) => p.pred(p.range[r][c])) && typeof S[r][c] === "number") {
          s += S[r][c] as number;
          n++;
        }
    return n ? s / n : DIV0();
  },
  SUMPRODUCT: (args) => {
    const ms = args.map(asMatrix);
    const R = ms[0].length;
    const C = ms[0][0].length;
    if (ms.some((m) => m.length !== R || m[0].length !== C)) return VALUE();
    let s = 0;
    for (let r = 0; r < R; r++)
      for (let c = 0; c < C; c++) {
        let p = 1;
        for (const m of ms) {
          const v = m[r][c];
          if (isError(v)) return v;
          p *= typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : 0;
        }
        s += p;
      }
    return s;
  },
  AND: (args) => {
    let any = false;
    for (const v of flattenAll(args)) {
      if (v === null || typeof v === "string") continue;
      const b = toBool(v);
      if (isError(b)) return b;
      any = true;
      if (!b) return false;
    }
    return any ? true : VALUE();
  },
  OR: (args) => {
    let any = false;
    for (const v of flattenAll(args)) {
      if (v === null || typeof v === "string") continue;
      const b = toBool(v);
      if (isError(b)) return b;
      any = true;
      if (b) return true;
    }
    return any ? false : VALUE();
  },
  NOT: ([a]) => {
    const b = toBool(a);
    return isError(b) ? b : !b;
  },
  TRUE: () => true,
  FALSE: () => false,
  ABS: mathFn(Math.abs),
  SIGN: mathFn(Math.sign),
  SQRT: mathFn((x) => (x < 0 ? NaN : Math.sqrt(x))),
  EXP: mathFn(Math.exp),
  LN: mathFn((x) => (x <= 0 ? NaN : Math.log(x))),
  LOG10: mathFn((x) => (x <= 0 ? NaN : Math.log10(x))),
  LOG: ([a, b]) => {
    const x = num(a);
    const base = b === undefined || b === null ? 10 : num(b);
    if (isError(x)) return x;
    if (isError(base)) return base;
    if (x <= 0 || base <= 0 || base === 1) return NUM();
    return Math.log(x) / Math.log(base);
  },
  INT: mathFn(Math.floor),
  PI: () => Math.PI,
  POWER: ([a, b]) => {
    const x = num(a);
    const y = num(b);
    if (isError(x)) return x;
    if (isError(y)) return y;
    const r = Math.pow(x, y);
    return Number.isFinite(r) ? r : NUM();
  },
  MOD: ([a, b]) => {
    const x = num(a);
    const y = num(b);
    if (isError(x)) return x;
    if (isError(y)) return y;
    if (y === 0) return DIV0();
    return x - y * Math.floor(x / y);
  },
  ROUND: ([a, d]) => {
    const x = num(a);
    const n = d === undefined ? 0 : num(d);
    if (isError(x)) return x;
    if (isError(n)) return n;
    return round(x, Math.trunc(n), "half");
  },
  ROUNDUP: ([a, d]) => {
    const x = num(a);
    const n = num(d ?? 0);
    if (isError(x)) return x;
    if (isError(n)) return n;
    return round(x, Math.trunc(n), "up");
  },
  ROUNDDOWN: ([a, d]) => {
    const x = num(a);
    const n = num(d ?? 0);
    if (isError(x)) return x;
    if (isError(n)) return n;
    return round(x, Math.trunc(n), "down");
  },
  NPV: ([rate, ...vals]) => {
    const r = num(rate);
    if (isError(r)) return r;
    const xs = numbers(vals);
    if (isError(xs)) return xs;
    if (r === -1) return DIV0();
    return xs.reduce((s, v, i) => s + v / Math.pow(1 + r, i + 1), 0);
  },
  IRR: ([vals, guess]) => {
    const xs = numbers([vals]);
    if (isError(xs)) return xs;
    const g = guess === undefined || guess === null ? 0.1 : num(guess);
    if (isError(g)) return g;
    return irr(xs, g);
  },
  XNPV: ([rate, vals, dates]) => {
    const r = num(rate);
    if (isError(r)) return r;
    const p = pairedNumbers(vals, dates);
    if (isError(p)) return p;
    return xnpv(r, p.x, p.y);
  },
  XIRR: ([vals, dates, guess]) => {
    const p = pairedNumbers(vals, dates);
    if (isError(p)) return p;
    const g = guess === undefined || guess === null ? 0.1 : num(guess);
    if (isError(g)) return g;
    return xirr(p.x, p.y, g);
  },
  PMT: ([rate, nper, pv, fv, type]) => {
    const r = num(rate),
      n = num(nper),
      p = num(pv),
      f = num(fv ?? 0),
      t = num(type ?? 0);
    for (const x of [r, n, p, f, t]) if (isError(x)) return x;
    const [R, N, P, F, T] = [r, n, p, f, t] as number[];
    if (R === 0) return -(P + F) / N;
    const pow = Math.pow(1 + R, N);
    return (-(P * pow + F) * R) / ((1 + R * T) * (pow - 1));
  },
  PV: ([rate, nper, pmt, fv, type]) => {
    const r = num(rate),
      n = num(nper),
      p = num(pmt),
      f = num(fv ?? 0),
      t = num(type ?? 0);
    for (const x of [r, n, p, f, t]) if (isError(x)) return x;
    const [R, N, PM, F, T] = [r, n, p, f, t] as number[];
    if (R === 0) return -(F + PM * N);
    const pow = Math.pow(1 + R, N);
    return -(F + (PM * (1 + R * T) * (pow - 1)) / R) / pow;
  },
  FV: ([rate, nper, pmt, pv, type]) => {
    const r = num(rate),
      n = num(nper),
      p = num(pmt),
      v = num(pv ?? 0),
      t = num(type ?? 0);
    for (const x of [r, n, p, v, t]) if (isError(x)) return x;
    const [R, N, PM, PV, T] = [r, n, p, v, t] as number[];
    if (R === 0) return -(PV + PM * N);
    const pow = Math.pow(1 + R, N);
    return -(PV * pow + (PM * (1 + R * T) * (pow - 1)) / R);
  },
  INDEX: ([range, rowNum, colNum]) => {
    const m = asMatrix(range);
    const r = rowNum === undefined || rowNum === null ? 0 : num(rowNum);
    const c = colNum === undefined || colNum === null ? 0 : num(colNum);
    if (isError(r)) return r;
    if (isError(c)) return c;
    let ri = Math.trunc(r);
    let ci = Math.trunc(c);
    if (m.length === 1 && ci === 0) {
      ci = ri;
      ri = 1;
    }
    if (m[0].length === 1 && ci === 0) ci = 1;
    if (ri === 0 && m.length === 1) ri = 1;
    if (ri < 1 || ci < 1 || ri > m.length || ci > m[0].length) return REF();
    return m[ri - 1][ci - 1];
  },
  MATCH: ([lookup, range, type]) => {
    const v = toScalar(lookup);
    if (isError(v)) return v;
    const vec = flattenAll([range]);
    const t = type === undefined || type === null ? 1 : num(type);
    if (isError(t)) return t;
    const i = lookupIndex(v, vec, Math.sign(t));
    return i < 0 ? NA() : i + 1;
  },
  VLOOKUP: ([lookup, range, colIdx, approx]) => {
    const v = toScalar(lookup);
    if (isError(v)) return v;
    const m = asMatrix(range);
    const ci = num(colIdx);
    if (isError(ci)) return ci;
    const exact = approx !== undefined && approx !== null && toBool(approx) === false;
    const i = lookupIndex(
      v,
      m.map((row) => row[0]),
      exact ? 0 : 1,
    );
    if (i < 0) return NA();
    if (ci < 1 || ci > m[0].length) return REF();
    return m[i][ci - 1];
  },
  HLOOKUP: ([lookup, range, rowIdx, approx]) => {
    const v = toScalar(lookup);
    if (isError(v)) return v;
    const m = asMatrix(range);
    const ri = num(rowIdx);
    if (isError(ri)) return ri;
    const exact = approx !== undefined && approx !== null && toBool(approx) === false;
    const i = lookupIndex(v, m[0], exact ? 0 : 1);
    if (i < 0) return NA();
    if (ri < 1 || ri > m.length) return REF();
    return m[ri - 1][i];
  },
  XLOOKUP: ([lookup, lookupArr, returnArr, ifNotFound]) => {
    const v = toScalar(lookup);
    if (isError(v)) return v;
    const vec = flattenAll([lookupArr]);
    const ret = asMatrix(returnArr);
    const i = lookupIndex(v, vec, 0);
    if (i < 0) return ifNotFound === undefined ? NA() : toScalar(ifNotFound);
    // vertical or horizontal
    if (ret.length === vec.length) return ret[i][0];
    return ret[0][i];
  },
  CHOOSE: () => VALUE(), // handled lazily by the evaluator
  ROWS: ([r]) => (isRange(r) ? r.rows.length : 1),
  COLUMNS: ([r]) => (isRange(r) ? r.rows[0].length : 1),
  ROW: ([r], ctx) => (r !== undefined && isRange(r) ? r.top : ctx.currentRow),
  COLUMN: ([r], ctx) => (r !== undefined && isRange(r) ? r.left : ctx.currentCol),
  ISERROR: ([a]) => isError(toScalar(a)),
  ISERR: ([a]) => {
    const s = toScalar(a);
    return isError(s) && s.code !== "#N/A";
  },
  ISNA: ([a]) => {
    const s = toScalar(a);
    return isError(s) && s.code === "#N/A";
  },
  ISNUMBER: ([a]) => typeof toScalar(a) === "number",
  ISTEXT: ([a]) => typeof toScalar(a) === "string",
  ISBLANK: ([a]) => toScalar(a) === null,
  NA: () => NA(),
  N: ([a]) => {
    const s = toScalar(a);
    return typeof s === "number" ? s : typeof s === "boolean" ? (s ? 1 : 0) : isError(s) ? s : 0;
  },
  VALUE: ([a]) => toNumber(a),
  DATE: ([y, m, d]) => {
    const Y = num(y),
      M = num(m),
      D = num(d);
    for (const x of [Y, M, D]) if (isError(x)) return x;
    return excelDate(Y as number, M as number, D as number);
  },
  YEAR: ([a]) => datePart(a, "y"),
  MONTH: ([a]) => datePart(a, "m"),
  DAY: ([a]) => datePart(a, "d"),
  EOMONTH: ([s, m]) => {
    const S = num(s),
      M = num(m);
    if (isError(S)) return S;
    if (isError(M)) return M;
    return eomonth(S, Math.trunc(M));
  },
  EDATE: ([s, m]) => {
    const S = num(s),
      M = num(m);
    if (isError(S)) return S;
    if (isError(M)) return M;
    const d = serialToDate(S);
    return excelDate(d.getUTCFullYear(), d.getUTCMonth() + 1 + Math.trunc(M), d.getUTCDate());
  },
  YEARFRAC: ([s, e]) => {
    const S = num(s),
      E = num(e);
    if (isError(S)) return S;
    if (isError(E)) return E;
    return Math.abs(E - S) / 365; // actual/365 basis only
  },
  CONCATENATE: (args) => {
    let s = "";
    for (const a of args) {
      const t = toText(a);
      if (isError(t)) return t;
      s += t;
    }
    return s;
  },
  CONCAT: (args) => {
    let s = "";
    for (const v of flattenAll(args)) {
      const t = toText(v);
      if (isError(t)) return t;
      s += t;
    }
    return s;
  },
  TEXT: ([v, f]) => {
    const fmt = toText(f);
    if (isError(fmt)) return fmt;
    return formatValue(toScalar(v), fmt);
  },
  LEFT: ([t, n]) => {
    const s = toText(t);
    const k = n === undefined ? 1 : num(n);
    if (isError(s)) return s;
    if (isError(k)) return k;
    return s.slice(0, k);
  },
  RIGHT: ([t, n]) => {
    const s = toText(t);
    const k = n === undefined ? 1 : num(n);
    if (isError(s)) return s;
    if (isError(k)) return k;
    return k === 0 ? "" : s.slice(-k);
  },
  MID: ([t, start, n]) => {
    const s = toText(t);
    const a = num(start);
    const k = num(n);
    if (isError(s)) return s;
    if (isError(a)) return a;
    if (isError(k)) return k;
    return s.substr(a - 1, k);
  },
  LEN: ([t]) => {
    const s = toText(t);
    return isError(s) ? s : s.length;
  },
  UPPER: ([t]) => {
    const s = toText(t);
    return isError(s) ? s : s.toUpperCase();
  },
  LOWER: ([t]) => {
    const s = toText(t);
    return isError(s) ? s : s.toLowerCase();
  },
  TRIM: ([t]) => {
    const s = toText(t);
    return isError(s) ? s : s.trim().replace(/ +/g, " ");
  },
  OFFSET: ([base, rows, cols, height, width], ctx) => {
    if (!isRange(base) || !base.sheet) return VALUE();
    const r = num(rows),
      c = num(cols);
    if (isError(r)) return r;
    if (isError(c)) return c;
    const h = height === undefined || height === null ? base.rows.length : num(height);
    const w = width === undefined || width === null ? base.rows[0].length : num(width);
    if (isError(h)) return h;
    if (isError(w)) return w;
    const top = base.top + Math.trunc(r);
    const left = base.left + Math.trunc(c);
    if (top < 1 || left < 1 || h < 1 || w < 1) return REF();
    const data = ctx.getRange(base.sheet, top, left, top + h - 1, left + w - 1);
    return { kind: "range", sheet: base.sheet, top, left, rows: data };
  },
};

/** Functions evaluated lazily (control flow) inside the evaluator. */
export const LAZY_FUNCTIONS = new Set(["IF", "IFERROR", "IFNA", "CHOOSE", "IFS", "SWITCH"]);

/** Functions recognised as belonging to market-data add-ins that cannot run outside the vendor terminal. */
export const ADDIN_FUNCTION_PATTERNS: { vendor: string; re: RegExp }[] = [
  { vendor: "Bloomberg", re: /^(BDP|BDH|BDS|BQL|BCURVE|BSRCH|BEQS)$/ },
  { vendor: "S&P Capital IQ", re: /^(CIQ|CIQRANGE|CIQAVG|CIQMIN|CIQMAX|CIQMEDIAN|CIQSUM|CIQPC|CIQAMOUNT)$/ },
  { vendor: "FactSet", re: /^(FDS|FDSB|FDS_CODE)$/ },
  { vendor: "Refinitiv", re: /^(TR|RDP\..*)$/ },
];

export const DYNAMIC_ARRAY_FUNCTIONS = new Set(["FILTER", "SORT", "SORTBY", "UNIQUE", "SEQUENCE", "LET", "LAMBDA", "RANDARRAY", "XMATCH", "TAKE", "DROP", "VSTACK", "HSTACK"]);
export const VOLATILE_FUNCTIONS = new Set(["OFFSET", "INDIRECT", "TODAY", "NOW", "RAND", "RANDBETWEEN"]);

export const SUPPORTED_FUNCTIONS = new Set([...Object.keys(FUNCTIONS), ...LAZY_FUNCTIONS]);
SUPPORTED_FUNCTIONS.delete("CHOOSE");
SUPPORTED_FUNCTIONS.add("CHOOSE");
