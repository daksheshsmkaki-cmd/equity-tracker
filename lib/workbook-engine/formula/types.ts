export type ErrorCode =
  | "#DIV/0!"
  | "#N/A"
  | "#NAME?"
  | "#NUM!"
  | "#REF!"
  | "#VALUE!"
  | "#NULL!"
  | "#CALC!"
  | "#CIRC!";

export class ExcelError {
  constructor(
    public readonly code: ErrorCode,
    public readonly detail?: string,
  ) {}
  toString() {
    return this.code;
  }
}

export const isError = (v: unknown): v is ExcelError => v instanceof ExcelError;

/** A single cell value. `null` is an empty cell (never silently zero outside Excel coercion rules). */
export type Scalar = number | string | boolean | ExcelError | null;

export interface RangeValue {
  kind: "range";
  sheet: string;
  top: number;
  left: number;
  rows: Scalar[][];
}

export type Value = Scalar | RangeValue;

export const isRange = (v: Value): v is RangeValue =>
  typeof v === "object" && v !== null && (v as RangeValue).kind === "range";

export interface CellRef {
  sheet: string | null; // null = same sheet as formula
  row: number; // 1-based
  col: number; // 1-based
  absRow: boolean;
  absCol: boolean;
}

export type AstNode =
  | { type: "num"; value: number }
  | { type: "str"; value: string }
  | { type: "bool"; value: boolean }
  | { type: "err"; value: ErrorCode }
  | {
      type: "ref";
      sheet: string | null;
      start: CellRef;
      end: CellRef | null; // null for single-cell reference
      fullCol?: boolean;
      fullRow?: boolean;
      external?: string;
    }
  | { type: "name"; name: string; sheet: string | null }
  | { type: "func"; name: string; args: AstNode[] }
  | { type: "unary"; op: "-" | "+"; arg: AstNode }
  | { type: "percent"; arg: AstNode }
  | { type: "binary"; op: string; left: AstNode; right: AstNode }
  | { type: "array"; rows: AstNode[][] }
  | { type: "missing" }; // omitted argument, e.g. IF(A1,,2)

export const colToIndex = (letters: string): number => {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
};

export const indexToCol = (index: number): string => {
  let s = "";
  let n = index;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

export const toA1 = (row: number, col: number) => `${indexToCol(col)}${row}`;

export const parseA1 = (addr: string): { row: number; col: number } => {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(addr.trim());
  if (!m) throw new Error(`Invalid cell address: ${addr}`);
  return { col: colToIndex(m[1]), row: parseInt(m[2], 10) };
};

export const cellKey = (sheet: string, row: number, col: number) => `${sheet}!${toA1(row, col)}`;

export const splitKey = (key: string): { sheet: string; addr: string } => {
  const i = key.lastIndexOf("!");
  return { sheet: key.slice(0, i), addr: key.slice(i + 1) };
};
