import { tokenize, type Token } from "./tokenizer";
import type { AstNode, ErrorCode } from "./types";

const BINARY_PRECEDENCE: Record<string, number> = {
  "=": 1,
  "<>": 1,
  "<": 1,
  ">": 1,
  "<=": 1,
  ">=": 1,
  "&": 2,
  "+": 3,
  "-": 3,
  "*": 4,
  "/": 4,
  "^": 5,
};

export class FormulaParseError extends Error {}

/** Parse an Excel formula (with or without the leading "=") into an AST. */
export function parseFormula(formula: string): AstNode {
  const tokens = tokenize(formula).filter((t) => t.type !== "ws");
  let pos = 0;
  const peek = (): Token | undefined => tokens[pos];
  const next = (): Token => {
    const t = tokens[pos++];
    if (!t) throw new FormulaParseError("Unexpected end of formula");
    return t;
  };

  function parseExpression(minPrec: number): AstNode {
    let left = parseUnary();
    for (;;) {
      const t = peek();
      if (!t || t.type !== "op" || !(t.value! in BINARY_PRECEDENCE)) break;
      const prec = BINARY_PRECEDENCE[t.value!];
      if (prec < minPrec) break;
      next();
      // all Excel binary operators are left-associative (including ^)
      const right = parseExpression(prec + 1);
      left = { type: "binary", op: t.value!, left, right };
    }
    return left;
  }

  function parseUnary(): AstNode {
    const t = peek();
    if (t && t.type === "op" && (t.value === "-" || t.value === "+")) {
      next();
      // Excel: unary minus binds tighter than ^  (=-2^2 returns 4)
      const arg = parseUnary();
      return { type: "unary", op: t.value as "-" | "+", arg };
    }
    return parsePostfix();
  }

  function parsePostfix(): AstNode {
    let node = parsePrimary();
    for (;;) {
      const t = peek();
      if (t && t.type === "op" && t.value === "%") {
        next();
        node = { type: "percent", arg: node };
        continue;
      }
      break;
    }
    return node;
  }

  function parseArgs(): AstNode[] {
    const args: AstNode[] = [];
    if (peek()?.type === "rparen") {
      next();
      return args;
    }
    for (;;) {
      const t = peek();
      if (t?.type === "comma") {
        args.push({ type: "missing" });
        next();
        continue;
      }
      if (t?.type === "rparen") {
        args.push({ type: "missing" });
        next();
        return args;
      }
      args.push(parseExpression(1));
      const sep = next();
      if (sep.type === "rparen") return args;
      if (sep.type !== "comma") throw new FormulaParseError(`Expected ',' or ')' but found '${sep.raw}'`);
      if (peek()?.type === "rparen") {
        args.push({ type: "missing" });
        next();
        return args;
      }
    }
  }

  function parseArray(): AstNode {
    const rows: AstNode[][] = [[]];
    for (;;) {
      const t = next();
      if (t.type === "rbrace") break;
      if (t.type === "comma") continue;
      if (t.type === "semicolon") {
        rows.push([]);
        continue;
      }
      let neg = false;
      let tok = t;
      if (t.type === "op" && t.value === "-") {
        neg = true;
        tok = next();
      }
      let node: AstNode;
      if (tok.type === "num") node = { type: "num", value: (neg ? -1 : 1) * parseFloat(tok.value!) };
      else if (tok.type === "str") node = { type: "str", value: tok.value! };
      else if (tok.type === "bool") node = { type: "bool", value: tok.value === "TRUE" };
      else if (tok.type === "err") node = { type: "err", value: tok.value as ErrorCode };
      else throw new FormulaParseError("Invalid array constant");
      rows[rows.length - 1].push(node);
    }
    return { type: "array", rows };
  }

  function parsePrimary(): AstNode {
    const t = next();
    switch (t.type) {
      case "num":
        return { type: "num", value: parseFloat(t.value!) };
      case "str":
        return { type: "str", value: t.value! };
      case "bool":
        return { type: "bool", value: t.value === "TRUE" };
      case "err":
        return { type: "err", value: t.value as ErrorCode };
      case "ref": {
        const r = t.ref!;
        return {
          type: "ref",
          sheet: r.sheet,
          start: r.start,
          end: r.end,
          fullCol: r.fullCol,
          fullRow: r.fullRow,
          external: r.external,
        };
      }
      case "name":
        return { type: "name", name: t.value!, sheet: (t as any).scopeSheet ?? null };
      case "func": {
        const open = next();
        if (open.type !== "lparen") throw new FormulaParseError("Expected '(' after function name");
        let name = t.value!;
        // strip future-function prefixes written by Excel
        name = name.replace(/^_XLFN\._XLWS\./, "").replace(/^_XLFN\./, "").replace(/^_XLWS\./, "");
        return { type: "func", name, args: parseArgs() };
      }
      case "lparen": {
        const e = parseExpression(1);
        const close = next();
        if (close.type !== "rparen") throw new FormulaParseError("Expected ')'");
        return e;
      }
      case "lbrace":
        return parseArray();
      default:
        throw new FormulaParseError(`Unexpected token '${t.raw}'`);
    }
  }

  if (tokens.length === 0) throw new FormulaParseError("Empty formula");
  const ast = parseExpression(1);
  // Range operator between two references produced by functions (A1:INDEX(..)) is not supported
  if (pos < tokens.length) throw new FormulaParseError(`Unexpected '${tokens[pos].raw}'`);
  return ast;
}

/** Collect function names used in an AST. */
export function collectFunctions(ast: AstNode, out = new Set<string>()): Set<string> {
  switch (ast.type) {
    case "func":
      out.add(ast.name);
      ast.args.forEach((a) => collectFunctions(a, out));
      break;
    case "unary":
    case "percent":
      collectFunctions(ast.arg, out);
      break;
    case "binary":
      collectFunctions(ast.left, out);
      collectFunctions(ast.right, out);
      break;
  }
  return out;
}
