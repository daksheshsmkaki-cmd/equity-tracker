import { compare, toBool, toNumber, toScalar, toText } from "./coerce";
import { elementwise, FUNCTIONS, type FunctionContext } from "./functions";
import { ExcelError, isError, isRange, type AstNode, type Scalar, type Value } from "./types";

export interface EvalContext extends FunctionContext {
  getCell(sheet: string, row: number, col: number): Scalar;
  resolveName(name: string, scopeSheet: string | null): AstNode | null;
  boundRange(sheet: string, bottom: number, right: number): { bottom: number; right: number };
  hasSheet(sheet: string): boolean;
}

function binaryScalar(op: string, a: Scalar, b: Scalar): Scalar {
  if (isError(a)) return a;
  if (isError(b)) return b;
  switch (op) {
    case "+":
    case "-":
    case "*":
    case "/":
    case "^": {
      const x = toNumber(a);
      const y = toNumber(b);
      if (isError(x)) return x;
      if (isError(y)) return y;
      let r: number;
      if (op === "+") r = x + y;
      else if (op === "-") r = x - y;
      else if (op === "*") r = x * y;
      else if (op === "/") {
        if (y === 0) return new ExcelError("#DIV/0!");
        r = x / y;
      } else {
        if (x === 0 && y === 0) return new ExcelError("#NUM!");
        r = Math.pow(x, y);
      }
      return Number.isFinite(r) ? r : new ExcelError("#NUM!");
    }
    case "&": {
      const x = toText(a);
      const y = toText(b);
      if (isError(x)) return x;
      if (isError(y)) return y;
      return x + y;
    }
    default: {
      const c = compare(a, b);
      switch (op) {
        case "=":
          return c === 0;
        case "<>":
          return c !== 0;
        case "<":
          return c < 0;
        case ">":
          return c > 0;
        case "<=":
          return c <= 0;
        case ">=":
          return c >= 0;
      }
      return new ExcelError("#VALUE!");
    }
  }
}

export function evaluate(ast: AstNode, ctx: EvalContext): Value {
  switch (ast.type) {
    case "num":
      return ast.value;
    case "str":
      return ast.value;
    case "bool":
      return ast.value;
    case "err":
      return new ExcelError(ast.value);
    case "missing":
      return null;
    case "array":
      return {
        kind: "range",
        sheet: "",
        top: 0,
        left: 0,
        rows: ast.rows.map((r) => r.map((n) => toScalar(evaluate(n, ctx)))),
      };
    case "ref": {
      if (ast.external) return new ExcelError("#REF!", "External workbook reference");
      const sheet = ast.sheet ?? ctx.currentSheet;
      if (!ctx.hasSheet(sheet)) return new ExcelError("#REF!", `Unknown sheet ${sheet}`);
      if (!ast.end) return ctx.getCell(sheet, ast.start.row, ast.start.col);
      let top = Math.min(ast.start.row, ast.end.row);
      let left = Math.min(ast.start.col, ast.end.col);
      let bottom = Math.max(ast.start.row, ast.end.row);
      let right = Math.max(ast.start.col, ast.end.col);
      if (ast.fullCol || ast.fullRow) {
        const b = ctx.boundRange(sheet, bottom, right);
        bottom = b.bottom;
        right = b.right;
        top = Math.min(top, bottom);
        left = Math.min(left, right);
      }
      return { kind: "range", sheet, top, left, rows: ctx.getRange(sheet, top, left, bottom, right) };
    }
    case "name": {
      const target = ctx.resolveName(ast.name, ast.sheet);
      if (!target) return new ExcelError("#NAME?", `Unknown name ${ast.name}`);
      return evaluate(target, ctx);
    }
    case "unary": {
      const v = evaluate(ast.arg, ctx);
      if (isRange(v) && !(v.rows.length === 1 && v.rows[0].length === 1))
        return elementwise(v, 0, (x) => {
          const n = toNumber(x);
          return isError(n) ? n : ast.op === "-" ? -n : n;
        });
      const n = toNumber(v);
      if (isError(n)) return n;
      return ast.op === "-" ? -n : n;
    }
    case "percent": {
      const n = toNumber(evaluate(ast.arg, ctx));
      return isError(n) ? n : n / 100;
    }
    case "binary": {
      const l = evaluate(ast.left, ctx);
      const r = evaluate(ast.right, ctx);
      const multi = (v: Value) => isRange(v) && !(v.rows.length === 1 && v.rows[0].length === 1);
      if (multi(l) || multi(r)) return elementwise(l, r, (x, y) => binaryScalar(ast.op, x, y));
      return binaryScalar(ast.op, toScalar(l), toScalar(r));
    }
    case "func":
      return callFunction(ast.name, ast.args, ctx);
  }
}

function callFunction(name: string, args: AstNode[], ctx: EvalContext): Value {
  switch (name) {
    case "IF": {
      const c = toBool(evaluate(args[0], ctx));
      if (isError(c)) return c;
      if (c) return args[1] ? evaluate(args[1], ctx) ?? 0 : true;
      return args[2] ? evaluate(args[2], ctx) ?? 0 : false;
    }
    case "IFS": {
      for (let i = 0; i < args.length; i += 2) {
        const c = toBool(evaluate(args[i], ctx));
        if (isError(c)) return c;
        if (c) return evaluate(args[i + 1], ctx);
      }
      return new ExcelError("#N/A");
    }
    case "SWITCH": {
      const v = toScalar(evaluate(args[0], ctx));
      if (isError(v)) return v;
      let i = 1;
      for (; i + 1 < args.length; i += 2) {
        const c = toScalar(evaluate(args[i], ctx));
        if (!isError(c) && compare(v, c) === 0) return evaluate(args[i + 1], ctx);
      }
      return i < args.length ? evaluate(args[i], ctx) : new ExcelError("#N/A");
    }
    case "IFERROR": {
      const v = evaluate(args[0], ctx);
      const s = toScalar(v);
      if (isError(s)) return args[1] ? evaluate(args[1], ctx) : 0;
      return v;
    }
    case "IFNA": {
      const v = evaluate(args[0], ctx);
      const s = toScalar(v);
      if (isError(s) && s.code === "#N/A") return args[1] ? evaluate(args[1], ctx) : 0;
      return v;
    }
    case "CHOOSE": {
      const idx = toNumber(evaluate(args[0], ctx));
      if (isError(idx)) return idx;
      const i = Math.trunc(idx);
      if (i < 1 || i >= args.length) return new ExcelError("#VALUE!");
      return evaluate(args[i], ctx);
    }
  }
  const fn = FUNCTIONS[name];
  if (!fn) return new ExcelError("#NAME?", `Unsupported function ${name}`);
  const values = args.map((a) => evaluate(a, ctx));
  try {
    return fn(values, ctx);
  } catch {
    return new ExcelError("#VALUE!");
  }
}
