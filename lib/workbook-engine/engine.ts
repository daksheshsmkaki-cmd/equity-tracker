import { evaluate, type EvalContext } from "./formula/evaluator";
import { toScalar } from "./formula/coerce";
import { parseFormula, collectFunctions } from "./formula/parser";
import { ADDIN_FUNCTION_PATTERNS, DYNAMIC_ARRAY_FUNCTIONS, SUPPORTED_FUNCTIONS } from "./formula/functions";
import { ExcelError, isError, parseA1, splitKey, toA1, type AstNode, type Scalar } from "./formula/types";
import type { CellData, SheetModel, WorkbookModel } from "./model";

export interface RecalcResult {
  durationMs: number;
  evaluated: number;
  errors: { key: string; code: string }[];
  circular: string[];
}

export interface CellInfo {
  key: string;
  sheet: string;
  addr: string;
  value: Scalar;
  cached: Scalar;
  formula?: string;
  isFormula: boolean;
  isStatic: boolean; // formula retained as cached value (unsupported)
  isOverridden: boolean;
  crossSheet: boolean;
}

const MAX_RANGE_EXPANSION = 50_000;

/**
 * Deterministic in-memory recalculation engine for parsed XLSX workbooks.
 * Original cached values are retained separately; analyst edits are overrides on hardcoded input cells only.
 */
export class WorkbookEngine {
  readonly wb: WorkbookModel;
  private sheetMap = new Map<string, SheetModel>();
  private asts = new Map<string, AstNode>();
  private staticFormulas = new Set<string>();
  private overrides = new Map<string, Scalar>();
  private values = new Map<string, Scalar>();
  private computing = new Set<string>();
  private order: string[] = [];
  readonly precedents = new Map<string, Set<string>>();
  readonly dependents = new Map<string, Set<string>>();
  private nameAsts = new Map<string, AstNode | null>();
  private evaluatedPass = new Set<string>();

  constructor(wb: WorkbookModel) {
    this.wb = wb;
    for (const s of wb.sheets) this.sheetMap.set(s.name.toLowerCase(), s);
    for (const s of wb.sheets) {
      for (const [addr, c] of s.cells) {
        if (!c.f) continue;
        const key = `${s.name}!${addr}`;
        try {
          const ast = parseFormula(c.f);
          const fns = collectFunctions(ast);
          const unsupported = [...fns].some(
            (fn) =>
              !SUPPORTED_FUNCTIONS.has(fn) ||
              DYNAMIC_ARRAY_FUNCTIONS.has(fn) ||
              ADDIN_FUNCTION_PATTERNS.some((p) => p.re.test(fn)),
          );
          if (unsupported || c.arrayRef) this.staticFormulas.add(key);
          else this.asts.set(key, ast);
        } catch {
          this.staticFormulas.add(key);
        }
      }
    }
    this.buildGraph();
  }

  // ---------- name & sheet resolution ----------
  sheet(name: string): SheetModel | undefined {
    return this.sheetMap.get(name.toLowerCase());
  }

  canonicalSheet(name: string): string {
    return this.sheet(name)?.name ?? name;
  }

  resolveName(name: string, scopeSheet: string | null, currentSheet?: string): AstNode | null {
    const lname = name.toLowerCase();
    const candidates = this.wb.names.filter((n) => n.name.toLowerCase() === lname);
    const local =
      candidates.find((n) => n.localSheet && (scopeSheet ?? currentSheet)?.toLowerCase() === n.localSheet.toLowerCase()) ??
      candidates.find((n) => !n.localSheet);
    if (!local) return null;
    const cacheKey = `${local.localSheet ?? ""}::${lname}`;
    if (this.nameAsts.has(cacheKey)) return this.nameAsts.get(cacheKey)!;
    let ast: AstNode | null = null;
    try {
      ast = parseFormula(local.ref);
    } catch {
      ast = null;
    }
    this.nameAsts.set(cacheKey, ast);
    return ast;
  }

  // ---------- dependency graph ----------
  private refsOf(ast: AstNode, sheet: string, out: Set<string>, depth = 0) {
    if (depth > 20) return;
    switch (ast.type) {
      case "ref": {
        if (ast.external) return;
        const sh = this.sheet(ast.sheet ?? sheet);
        if (!sh) return;
        if (!ast.end) {
          out.add(`${sh.name}!${toA1(ast.start.row, ast.start.col)}`);
          return;
        }
        const top = Math.min(ast.start.row, ast.end.row);
        const bottom = Math.min(Math.max(ast.start.row, ast.end.row), sh.maxRow);
        const left = Math.min(ast.start.col, ast.end.col);
        const right = Math.min(Math.max(ast.start.col, ast.end.col), sh.maxCol);
        const area = (bottom - top + 1) * (right - left + 1);
        if (area > sh.cells.size || area > MAX_RANGE_EXPANSION) {
          for (const addr of sh.cells.keys()) {
            const p = parseA1(addr);
            if (p.row >= top && p.row <= bottom && p.col >= left && p.col <= right) out.add(`${sh.name}!${addr}`);
          }
        } else {
          for (let r = top; r <= bottom; r++)
            for (let c = left; c <= right; c++) {
              const a = toA1(r, c);
              if (sh.cells.has(a)) out.add(`${sh.name}!${a}`);
            }
        }
        return;
      }
      case "name": {
        const t = this.resolveName(ast.name, ast.sheet, sheet);
        if (t) this.refsOf(t, sheet, out, depth + 1);
        return;
      }
      case "func":
        ast.args.forEach((a) => this.refsOf(a, sheet, out, depth));
        return;
      case "unary":
      case "percent":
        this.refsOf(ast.arg, sheet, out, depth);
        return;
      case "binary":
        this.refsOf(ast.left, sheet, out, depth);
        this.refsOf(ast.right, sheet, out, depth);
        return;
    }
  }

  private buildGraph() {
    for (const [key, ast] of this.asts) {
      const { sheet } = splitKey(key);
      const refs = new Set<string>();
      this.refsOf(ast, sheet, refs);
      this.precedents.set(key, refs);
      for (const r of refs) {
        if (!this.dependents.has(r)) this.dependents.set(r, new Set());
        this.dependents.get(r)!.add(key);
      }
    }
    // Kahn topological order over evaluable formula cells
    const indeg = new Map<string, number>();
    for (const key of this.asts.keys()) indeg.set(key, 0);
    for (const [key, refs] of this.precedents) {
      let n = 0;
      for (const r of refs) if (this.asts.has(r)) n++;
      indeg.set(key, n);
    }
    const queue: string[] = [];
    for (const [k, d] of indeg) if (d === 0) queue.push(k);
    const order: string[] = [];
    while (queue.length) {
      const k = queue.pop()!;
      order.push(k);
      for (const dep of this.dependents.get(k) ?? []) {
        if (!indeg.has(dep)) continue;
        const d = indeg.get(dep)! - 1;
        indeg.set(dep, d);
        if (d === 0) queue.push(dep);
      }
    }
    // Remaining cells participate in (or depend on) cycles; evaluate them last via recursion
    const inOrder = new Set(order);
    for (const k of this.asts.keys()) if (!inOrder.has(k)) order.push(k);
    this.order = order;
  }

  // ---------- evaluation ----------
  private ctxFor(sheet: string, row: number, col: number): EvalContext {
    return {
      currentSheet: sheet,
      currentRow: row,
      currentCol: col,
      getCell: (s, r, c) => this.valueAt(this.canonicalSheet(s), r, c),
      getRange: (s, top, left, bottom, right) => {
        const name = this.canonicalSheet(s);
        const sh = this.sheet(name);
        const rows: Scalar[][] = [];
        const b = sh ? Math.min(bottom, Math.max(sh.maxRow, top)) : bottom;
        const rt = sh ? Math.min(right, Math.max(sh.maxCol, left)) : right;
        for (let r = top; r <= b; r++) {
          const row: Scalar[] = [];
          for (let c = left; c <= rt; c++) row.push(this.valueAt(name, r, c));
          rows.push(row);
        }
        return rows;
      },
      resolveName: (n, scope) => this.resolveName(n, scope, sheet),
      boundRange: (s, bottom, right) => {
        const sh = this.sheet(s);
        return { bottom: Math.min(bottom, sh?.maxRow ?? 1), right: Math.min(right, sh?.maxCol ?? 1) };
      },
      hasSheet: (s) => this.sheetMap.has(s.toLowerCase()),
    };
  }

  private valueAt(sheet: string, row: number, col: number): Scalar {
    return this.computeKey(`${sheet}!${toA1(row, col)}`);
  }

  private computeKey(key: string): Scalar {
    if (this.overrides.has(key)) return this.overrides.get(key)!;
    const ast = this.asts.get(key);
    if (!ast) {
      const { sheet, addr } = splitKey(key);
      return this.sheet(sheet)?.cells.get(addr)?.v ?? null;
    }
    if (this.evaluatedPass.has(key)) return this.values.get(key) ?? null;
    if (this.computing.has(key)) return new ExcelError("#CIRC!", "Circular reference");
    this.computing.add(key);
    const { sheet, addr } = splitKey(key);
    const p = parseA1(addr);
    let v: Scalar;
    try {
      v = toScalar(evaluate(ast, this.ctxFor(sheet, p.row, p.col)));
    } catch (e) {
      v = new ExcelError("#VALUE!", e instanceof Error ? e.message : undefined);
    }
    if (typeof v === "number" && !Number.isFinite(v)) v = new ExcelError("#NUM!");
    this.computing.delete(key);
    this.values.set(key, v);
    this.evaluatedPass.add(key);
    return v;
  }

  recalc(): RecalcResult {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    this.values.clear();
    this.evaluatedPass.clear();
    this.computing.clear();
    const errors: { key: string; code: string }[] = [];
    const circular: string[] = [];
    for (const key of this.order) {
      const v = this.computeKey(key);
      if (isError(v)) {
        errors.push({ key, code: v.code });
        if (v.code === "#CIRC!") circular.push(key);
      }
    }
    const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
    return { durationMs: t1 - t0, evaluated: this.order.length, errors, circular };
  }

  // ---------- inputs ----------
  isFormulaCell(key: string) {
    return this.asts.has(key) || this.staticFormulas.has(key);
  }

  setInput(key: string, value: Scalar) {
    if (this.isFormulaCell(key)) throw new Error(`${key} contains a formula; only hardcoded input cells can be edited`);
    this.overrides.set(key, value);
  }

  setInputs(edits: Record<string, Scalar>) {
    for (const [k, v] of Object.entries(edits)) this.setInput(k, v);
  }

  clearInput(key: string) {
    this.overrides.delete(key);
  }

  clearInputs() {
    this.overrides.clear();
  }

  getOverrides(): Record<string, Scalar> {
    return Object.fromEntries(this.overrides);
  }

  /** Current value after recalculation (falls back to cached value for unevaluated/static cells). */
  get(key: string): Scalar {
    const [sheetPart, addr] = [key.slice(0, key.lastIndexOf("!")), key.slice(key.lastIndexOf("!") + 1)];
    const k = `${this.canonicalSheet(sheetPart)}!${addr.replace(/\$/g, "").toUpperCase()}`;
    if (this.overrides.has(k)) return this.overrides.get(k)!;
    if (this.values.has(k)) return this.values.get(k)!;
    if (this.asts.has(k)) return this.computeKey(k);
    const { sheet, addr: a } = splitKey(k);
    return this.sheet(sheet)?.cells.get(a)?.v ?? null;
  }

  getNumber(key: string): number | null {
    const v = this.get(key);
    return typeof v === "number" ? v : null;
  }

  /** Evaluate a defined name (single cell) to a value. */
  getName(name: string): Scalar {
    const ast = this.resolveName(name, null);
    if (!ast) return new ExcelError("#NAME?");
    if (ast.type === "ref" && !ast.end) {
      const sheet = ast.sheet ?? this.wb.sheets[0].name;
      return this.get(`${sheet}!${toA1(ast.start.row, ast.start.col)}`);
    }
    return toScalar(evaluate(ast, this.ctxFor(this.wb.sheets[0].name, 1, 1)));
  }

  /** Resolve a defined name to a single-cell key, if it refers to one. */
  nameToKey(name: string): string | null {
    const ast = this.resolveName(name, null);
    if (ast && ast.type === "ref" && !ast.end && ast.sheet) return `${this.canonicalSheet(ast.sheet)}!${toA1(ast.start.row, ast.start.col)}`;
    return null;
  }

  info(key: string): CellInfo {
    const { sheet, addr } = splitKey(key);
    const cell: CellData | undefined = this.sheet(sheet)?.cells.get(addr);
    return {
      key,
      sheet,
      addr,
      value: this.get(key),
      cached: cell?.v ?? null,
      formula: cell?.f,
      isFormula: !!cell?.f,
      isStatic: this.staticFormulas.has(key),
      isOverridden: this.overrides.has(key),
      crossSheet: !!cell?.f && /!/.test(cell.f),
    };
  }

  /** All downstream formula cells affected by a key (transitive). */
  downstream(key: string, limit = 20000): Set<string> {
    const seen = new Set<string>();
    const stack = [key];
    while (stack.length && seen.size < limit) {
      const k = stack.pop()!;
      for (const d of this.dependents.get(k) ?? []) {
        if (!seen.has(d)) {
          seen.add(d);
          stack.push(d);
        }
      }
    }
    return seen;
  }

  upstream(key: string, limit = 20000): Set<string> {
    const seen = new Set<string>();
    const stack = [key];
    while (stack.length && seen.size < limit) {
      const k = stack.pop()!;
      for (const d of this.precedents.get(k) ?? []) {
        if (!seen.has(d)) {
          seen.add(d);
          stack.push(d);
        }
      }
    }
    return seen;
  }

  /** Shortest dependency chain from an input cell to an output cell, or null if unconnected. */
  chain(from: string, to: string): string[] | null {
    const parent = new Map<string, string>();
    const queue = [from];
    const seen = new Set([from]);
    while (queue.length) {
      const k = queue.shift()!;
      if (k === to) {
        const path = [k];
        while (parent.has(path[0])) path.unshift(parent.get(path[0])!);
        return path;
      }
      for (const d of this.dependents.get(k) ?? []) {
        if (!seen.has(d)) {
          seen.add(d);
          parent.set(d, k);
          queue.push(d);
        }
      }
    }
    return null;
  }

  isUnresolvedDependency(key: string): boolean {
    return this.staticFormulas.has(key);
  }

  get formulaCount() {
    return this.asts.size + this.staticFormulas.size;
  }

  get staticFormulaKeys() {
    return [...this.staticFormulas];
  }
}
