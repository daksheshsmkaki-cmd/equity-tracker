import { colToIndex, indexToCol, type CellRef, type ErrorCode } from "./types";

export type TokenType =
  | "num"
  | "str"
  | "bool"
  | "err"
  | "ref"
  | "name"
  | "func"
  | "op"
  | "lparen"
  | "rparen"
  | "comma"
  | "semicolon"
  | "lbrace"
  | "rbrace"
  | "ws";

export interface Token {
  type: TokenType;
  raw: string;
  value?: string;
  ref?: {
    sheet: string | null;
    external?: string;
    start: CellRef;
    end: CellRef | null;
    fullCol?: boolean;
    fullRow?: boolean;
  };
}

const ERRORS: ErrorCode[] = ["#DIV/0!", "#N/A", "#NAME?", "#NUM!", "#REF!", "#VALUE!", "#NULL!", "#CALC!"];

// Sheet prefix: optional external workbook index [n], then quoted or bare sheet name, then "!"
const SHEET_RE = /^(?:\[(\d+)\])?(?:'((?:[^']|'')+)'|([A-Za-z_À-￿][A-Za-z0-9_.À-￿]*))!/;
const CELL_RANGE_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?(?![A-Za-z0-9_(.])/;
const COL_RANGE_RE = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_(.])/;
const ROW_RANGE_RE = /^(\$?)(\d+):(\$?)(\d+)(?![0-9])/;
const NUMBER_RE = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENT_RE = /^[A-Za-z_\\À-￿][A-Za-z0-9_.À-￿]*/;

const MAX_ROW = 1048576;
const MAX_COL = 16384;

function tryRef(src: string, prefix: { sheet: string | null; external?: string; len: number }): Token | null {
  const rest = src.slice(prefix.len);
  let m = CELL_RANGE_RE.exec(rest);
  if (m) {
    const start: CellRef = { sheet: prefix.sheet, absCol: !!m[1], col: colToIndex(m[2]), absRow: !!m[3], row: +m[4] };
    if (start.col > MAX_COL || start.row > MAX_ROW || start.row < 1) return null;
    const end: CellRef | null = m[6]
      ? { sheet: prefix.sheet, absCol: !!m[5], col: colToIndex(m[6]), absRow: !!m[7], row: +m[8] }
      : null;
    return {
      type: "ref",
      raw: src.slice(0, prefix.len + m[0].length),
      ref: { sheet: prefix.sheet, external: prefix.external, start, end },
    };
  }
  m = COL_RANGE_RE.exec(rest);
  if (m) {
    return {
      type: "ref",
      raw: src.slice(0, prefix.len + m[0].length),
      ref: {
        sheet: prefix.sheet,
        external: prefix.external,
        start: { sheet: prefix.sheet, absCol: !!m[1], col: colToIndex(m[2]), absRow: true, row: 1 },
        end: { sheet: prefix.sheet, absCol: !!m[3], col: colToIndex(m[4]), absRow: true, row: MAX_ROW },
        fullCol: true,
      },
    };
  }
  m = ROW_RANGE_RE.exec(rest);
  if (m && prefix.len > 0) {
    // bare "1:2" without sheet prefix is ambiguous with numbers in our tokenizer; only accept with sheet prefix
    return {
      type: "ref",
      raw: src.slice(0, prefix.len + m[0].length),
      ref: {
        sheet: prefix.sheet,
        external: prefix.external,
        start: { sheet: prefix.sheet, absCol: true, col: 1, absRow: !!m[1], row: +m[2] },
        end: { sheet: prefix.sheet, absCol: true, col: MAX_COL, absRow: !!m[3], row: +m[4] },
        fullRow: true,
      },
    };
  }
  return null;
}

export function tokenize(formula: string): Token[] {
  const src = formula.startsWith("=") ? formula.slice(1) : formula;
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const rest = src.slice(i);
    if (ch === " " || ch === "\n" || ch === "\r" || ch === "\t") {
      let j = i;
      while (j < src.length && /\s/.test(src[j])) j++;
      tokens.push({ type: "ws", raw: src.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let s = "";
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            s += '"';
            j += 2;
            continue;
          }
          break;
        }
        s += src[j++];
      }
      if (j >= src.length) throw new Error("Unterminated string literal");
      tokens.push({ type: "str", raw: src.slice(i, j + 1), value: s });
      i = j + 1;
      continue;
    }
    if (ch === "#") {
      const e = ERRORS.find((code) => rest.toUpperCase().startsWith(code));
      if (e) {
        tokens.push({ type: "err", raw: rest.slice(0, e.length), value: e });
        i += e.length;
        continue;
      }
      throw new Error(`Unknown error literal at ${i}`);
    }
    // sheet-qualified or external references
    if (ch === "'" || ch === "[" || /[A-Za-z_À-￿]/.test(ch)) {
      const sm = SHEET_RE.exec(rest);
      if (sm) {
        const sheet = (sm[2] ?? sm[3]).replace(/''/g, "'");
        const t = tryRef(rest, { sheet, external: sm[1], len: sm[0].length });
        if (t) {
          tokens.push(t);
          i += t.raw.length;
          continue;
        }
        // sheet-scoped defined name e.g. Sheet1!MyName
        const nm = IDENT_RE.exec(rest.slice(sm[0].length));
        if (nm) {
          tokens.push({ type: "name", raw: rest.slice(0, sm[0].length + nm[0].length), value: nm[0] });
          (tokens[tokens.length - 1] as Token & { sheet?: string }).ref = undefined;
          (tokens[tokens.length - 1] as any).scopeSheet = sheet;
          i += sm[0].length + nm[0].length;
          continue;
        }
      }
    }
    if (ch === "$" || /[A-Za-z]/.test(ch)) {
      const t = tryRef(rest, { sheet: null, len: 0 });
      if (t) {
        tokens.push(t);
        i += t.raw.length;
        continue;
      }
    }
    if (/[0-9.]/.test(ch)) {
      const m = NUMBER_RE.exec(rest);
      if (m) {
        tokens.push({ type: "num", raw: m[0], value: m[0] });
        i += m[0].length;
        continue;
      }
    }
    if (/[A-Za-z_\\À-￿]/.test(ch)) {
      const m = IDENT_RE.exec(rest)!;
      const word = m[0];
      const j = i + word.length;
      // skip whitespace to check for "("
      let k = j;
      while (k < src.length && src[k] === " ") k++;
      if (src[k] === "(") {
        tokens.push({ type: "func", raw: word, value: word.toUpperCase() });
        i = j;
        continue;
      }
      const up = word.toUpperCase();
      if (up === "TRUE" || up === "FALSE") {
        tokens.push({ type: "bool", raw: word, value: up });
      } else {
        tokens.push({ type: "name", raw: word, value: word });
      }
      i = j;
      continue;
    }
    const two = rest.slice(0, 2);
    if (two === "<=" || two === ">=" || two === "<>") {
      tokens.push({ type: "op", raw: two, value: two });
      i += 2;
      continue;
    }
    if ("+-*/^&=<>%:".includes(ch)) {
      tokens.push({ type: "op", raw: ch, value: ch });
      i++;
      continue;
    }
    if (ch === "(") tokens.push({ type: "lparen", raw: ch });
    else if (ch === ")") tokens.push({ type: "rparen", raw: ch });
    else if (ch === ",") tokens.push({ type: "comma", raw: ch });
    else if (ch === ";") tokens.push({ type: "semicolon", raw: ch });
    else if (ch === "{") tokens.push({ type: "lbrace", raw: ch });
    else if (ch === "}") tokens.push({ type: "rbrace", raw: ch });
    else throw new Error(`Unexpected character '${ch}' in formula`);
    i++;
  }
  return tokens;
}

function refText(r: CellRef, fullCol?: boolean, fullRow?: boolean): string {
  if (fullCol) return `${r.absCol ? "$" : ""}${indexToCol(r.col)}`;
  if (fullRow) return `${r.absRow ? "$" : ""}${r.row}`;
  return `${r.absCol ? "$" : ""}${indexToCol(r.col)}${r.absRow ? "$" : ""}${r.row}`;
}

/**
 * Translate a formula by a row/column offset (used to expand Excel shared formulas).
 * Only relative row/column components move; all other text is preserved verbatim.
 */
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  if (dRow === 0 && dCol === 0) return formula;
  const tokens = tokenize(formula);
  let out = "";
  for (const t of tokens) {
    if (t.type !== "ref" || !t.ref) {
      out += t.raw;
      continue;
    }
    const { start, end, fullCol, fullRow } = t.ref;
    const move = (r: CellRef): CellRef => ({
      ...r,
      row: r.absRow || fullCol ? r.row : r.row + dRow,
      col: r.absCol || fullRow ? r.col : r.col + dCol,
    });
    const s = move(start);
    const e = end ? move(end) : null;
    if (s.row < 1 || s.col < 1 || (e && (e.row < 1 || e.col < 1))) {
      out += "#REF!";
      continue;
    }
    const prefixEnd = t.raw.lastIndexOf("!");
    const prefix = prefixEnd >= 0 ? t.raw.slice(0, prefixEnd + 1) : "";
    out += prefix + refText(s, fullCol, fullRow) + (e ? ":" + refText(e, fullCol, fullRow) : "");
  }
  return out;
}
