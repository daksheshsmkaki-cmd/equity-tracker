import { ExcelError, isError, isRange, type Scalar, type Value } from "./types";

export function toScalar(v: Value): Scalar {
  if (isRange(v)) {
    if (v.rows.length === 1 && v.rows[0].length === 1) return v.rows[0][0];
    // implicit intersection is not modelled; use the top-left value (flagged as a dynamic-array case)
    return v.rows[0]?.[0] ?? null;
  }
  return v;
}

export function toNumber(v: Value): number | ExcelError {
  const s = toScalar(v);
  if (s === null) return 0;
  if (typeof s === "number") return s;
  if (typeof s === "boolean") return s ? 1 : 0;
  if (isError(s)) return s;
  const trimmed = s.trim();
  if (trimmed === "") return new ExcelError("#VALUE!");
  const pct = /^(-?[\d.,]+)%$/.exec(trimmed);
  if (pct) {
    const n = Number(pct[1].replace(/,/g, ""));
    return Number.isFinite(n) ? n / 100 : new ExcelError("#VALUE!");
  }
  const n = Number(trimmed.replace(/,/g, ""));
  return Number.isFinite(n) ? n : new ExcelError("#VALUE!");
}

export function toBool(v: Value): boolean | ExcelError {
  const s = toScalar(v);
  if (s === null) return false;
  if (typeof s === "boolean") return s;
  if (typeof s === "number") return s !== 0;
  if (isError(s)) return s;
  const up = s.toUpperCase();
  if (up === "TRUE") return true;
  if (up === "FALSE") return false;
  return new ExcelError("#VALUE!");
}

export function toText(v: Value): string | ExcelError {
  const s = toScalar(v);
  if (s === null) return "";
  if (typeof s === "string") return s;
  if (typeof s === "boolean") return s ? "TRUE" : "FALSE";
  if (isError(s)) return s;
  return formatGeneral(s);
}

export function formatGeneral(n: number): string {
  if (Number.isInteger(n)) return String(n);
  const r = Number(n.toPrecision(15));
  return String(r);
}

/** Flatten values for aggregate functions. Range members ignore text/bools (Excel semantics); direct args coerce. */
export function flattenNumbers(args: Value[], opts: { includeDirectText?: boolean } = {}): number[] | ExcelError {
  const out: number[] = [];
  for (const a of args) {
    if (isRange(a)) {
      for (const row of a.rows)
        for (const c of row) {
          if (isError(c)) return c;
          if (typeof c === "number") out.push(c);
        }
    } else {
      if (a === null) continue;
      if (isError(a)) return a;
      if (typeof a === "number") out.push(a);
      else if (typeof a === "boolean") out.push(a ? 1 : 0);
      else if (typeof a === "string") {
        const n = toNumber(a);
        if (isError(n)) {
          if (opts.includeDirectText) return n;
          return n;
        }
        out.push(n);
      }
    }
  }
  return out;
}

export function flattenAll(args: Value[]): Scalar[] {
  const out: Scalar[] = [];
  for (const a of args) {
    if (isRange(a)) for (const row of a.rows) for (const c of row) out.push(c);
    else out.push(a);
  }
  return out;
}

export function asMatrix(v: Value): Scalar[][] {
  if (isRange(v)) return v.rows;
  return [[v]];
}

/** Excel comparison: numbers < text < booleans; text is case-insensitive. Empty compares as 0 / "". */
export function compare(a: Scalar, b: Scalar): number {
  const rank = (x: Scalar) => (typeof x === "number" ? 0 : typeof x === "string" ? 1 : typeof x === "boolean" ? 2 : 0);
  let x = a;
  let y = b;
  if (x === null) x = typeof y === "string" ? "" : typeof y === "boolean" ? false : 0;
  if (y === null) y = typeof x === "string" ? "" : typeof x === "boolean" ? false : 0;
  const rx = rank(x);
  const ry = rank(y);
  if (rx !== ry) return rx - ry;
  if (typeof x === "number" && typeof y === "number") return x === y ? 0 : x < y ? -1 : 1;
  if (typeof x === "string" && typeof y === "string") {
    const ux = x.toUpperCase();
    const uy = y.toUpperCase();
    return ux === uy ? 0 : ux < uy ? -1 : 1;
  }
  if (typeof x === "boolean" && typeof y === "boolean") return x === y ? 0 : x ? 1 : -1;
  return 0;
}

/** Build a predicate for SUMIF/COUNTIF style criteria. */
export function makeCriteria(criteria: Scalar): (v: Scalar) => boolean {
  if (typeof criteria === "number" || typeof criteria === "boolean") {
    return (v) => v !== null && !isError(v) && compare(v, criteria) === 0;
  }
  if (criteria === null) return (v) => v === null || v === "";
  if (isError(criteria)) return (v) => isError(v) && v.code === criteria.code;
  const m = /^(<=|>=|<>|=|<|>)?(.*)$/s.exec(criteria)!;
  const op = m[1] ?? "=";
  const raw = m[2];
  const num = raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
  const wildcard = /[*?]/.test(raw);
  const re = wildcard
    ? new RegExp(
        "^" +
          raw
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*/g, ".*")
            .replace(/\?/g, ".") +
          "$",
        "i",
      )
    : null;
  return (v) => {
    if (isError(v)) return false;
    if (op === "=" || op === "<>") {
      let eq: boolean;
      if (raw === "") eq = v === null || v === "";
      else if (num !== null) eq = typeof v === "number" ? v === num : typeof v === "string" && Number(v) === num;
      else if (re) eq = typeof v === "string" && re.test(v);
      else eq = typeof v === "string" && v.toUpperCase() === raw.toUpperCase();
      return op === "=" ? eq : !eq;
    }
    if (num !== null) {
      if (typeof v !== "number") return false;
      const c = v - num;
      return op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
    }
    if (typeof v !== "string") return false;
    const c = compare(v, raw);
    return op === "<" ? c < 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c >= 0;
  };
}
