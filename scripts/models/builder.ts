import ExcelJS from "exceljs";

/** Minimal row-spec workbook builder that enforces banking formatting conventions. */

export type Cell = number | string | null | undefined;

export const FMT = {
  mm: '#,##0.0_);(#,##0.0);"–"_)',
  int: '#,##0_);(#,##0);"–"_)',
  pct: '0.0%_);(0.0%);"–"_)',
  pct2: '0.00%_);(0.00%);"–"_)',
  x: '0.0"x"_);(0.0"x")',
  usd: '$#,##0.00_);($#,##0.00)',
  num1: '#,##0.0_);(#,##0.0)',
  num2: '#,##0.00_);(#,##0.00)',
  gen: "General",
};

export const COLORS = {
  input: "FF0000FF",
  link: "FF008000",
  calc: "FF000000",
  navy: "FF1F3864",
  histFill: "FFF2F2F2",
  projFill: "FFDDEBF7",
  sectionText: "FF1F3864",
  white: "FFFFFFFF",
  muted: "FF595959",
};

export interface ColCtx {
  col: string;
  prev: string;
  i: number; // 0-based within its block
  t: number; // 1-based forecast period
}

export interface RowDef {
  key?: string;
  type?: "title" | "subtitle" | "header" | "section" | "blank" | "data" | "note";
  label?: string;
  unit?: string;
  fmt?: string;
  hist?: (c: ColCtx) => Cell;
  proj?: (c: ColCtx) => Cell;
  single?: () => Cell;
  cells?: Record<string, Cell>; // free layout
  cellFmt?: Record<string, string>;
  bold?: boolean;
  total?: boolean;
  name?: string; // defined name for single-value cell (column C)
  indent?: number;
}

export interface SheetDef {
  key: string;
  name: string;
  rows: RowDef[];
  widths?: Record<string, number>;
  freeze?: { x: number; y: number };
  histCols?: string[];
  projCols?: string[];
  headerLabels?: Record<string, string>;
  tab?: string;
}

export const HIST = ["C", "D", "E"];
export const PROJ = ["F", "G", "H", "I", "J"];
export const YEARS_H = ["FY2023A", "FY2024A", "FY2025A"];
export const YEARS_P = ["FY2026E", "FY2027E", "FY2028E", "FY2029E", "FY2030E"];

const prevCol = (c: string) => String.fromCharCode(c.charCodeAt(0) - 1);

export class ModelBuilder {
  private rowIndex = new Map<string, number>();
  private sheetNames = new Map<string, string>();
  private current = "";

  constructor(private defs: SheetDef[]) {
    for (const d of defs) {
      this.sheetNames.set(d.key, d.name);
      d.rows.forEach((r, i) => {
        if (r.key) this.rowIndex.set(`${d.key}.${r.key}`, i + 1);
      });
    }
  }

  has(sheetKey: string) {
    return this.sheetNames.has(sheetKey);
  }

  row(sheetKey: string, rowKey: string): number {
    const n = this.rowIndex.get(`${sheetKey}.${rowKey}`);
    if (!n) throw new Error(`Unknown row ${sheetKey}.${rowKey}`);
    return n;
  }

  sheetRef(sheetKey: string): string {
    const name = this.sheetNames.get(sheetKey);
    if (!name) throw new Error(`Unknown sheet ${sheetKey}`);
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `'${name}'`;
  }

  /** Reference a row in a column; same-sheet references omit the sheet prefix. */
  r(sheetKey: string, rowKey: string, col: string, abs = false): string {
    const n = this.row(sheetKey, rowKey);
    const a = abs ? `$${col}$${n}` : `${col}${n}`;
    return sheetKey === this.current ? a : `${this.sheetRef(sheetKey)}!${a}`;
  }

  async build(): Promise<ExcelJS.Workbook> {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Equity Tracker sample model generator";
    wb.calcProperties.fullCalcOnLoad = true;
    for (const def of this.defs) {
      this.current = def.key;
      const ws = wb.addWorksheet(def.name, {
        views: [{ state: "frozen", xSplit: def.freeze?.x ?? 2, ySplit: def.freeze?.y ?? 4, showGridLines: false }],
        properties: { tabColor: def.tab ? { argb: def.tab } : undefined },
      });
      const widths = { A: 46, B: 11, ...Object.fromEntries([...HIST, ...PROJ].map((c) => [c, 12])), ...(def.widths ?? {}) };
      for (const [c, w] of Object.entries(widths)) ws.getColumn(c).width = w;
      const histCols = def.histCols ?? HIST;
      const projCols = def.projCols ?? PROJ;
      def.rows.forEach((r, idx) => {
        const n = idx + 1;
        const row = ws.getRow(n);
        row.font = { name: "Arial", size: 9 };
        const put = (col: string, v: Cell, fmt?: string, opts: { bold?: boolean; italic?: boolean } = {}) => {
          if (v === undefined || v === null) return;
          const cell = ws.getCell(`${col}${n}`);
          if (typeof v === "string" && v.startsWith("=")) {
            cell.value = { formula: v.slice(1) } as ExcelJS.CellFormulaValue;
            cell.font = { name: "Arial", size: 9, bold: opts.bold || r.total || r.bold, color: { argb: /!/.test(v) ? COLORS.link : COLORS.calc } };
          } else if (typeof v === "number") {
            cell.value = v;
            cell.font = { name: "Arial", size: 9, bold: opts.bold || r.total || r.bold, color: { argb: COLORS.input } };
          } else {
            cell.value = v;
            cell.font = { name: "Arial", size: 9, bold: opts.bold || r.bold, italic: opts.italic, color: { argb: COLORS.calc } };
          }
          if (fmt) cell.numFmt = fmt;
          if (r.total) cell.border = { top: { style: "thin", color: { argb: "FF7F7F7F" } } };
        };
        switch (r.type) {
          case "title":
            ws.getCell(`A${n}`).value = r.label;
            ws.getCell(`A${n}`).font = { name: "Arial", size: 12, bold: true, color: { argb: COLORS.navy } };
            return;
          case "subtitle":
          case "note":
            ws.getCell(`A${n}`).value = r.label;
            ws.getCell(`A${n}`).font = { name: "Arial", size: 8, italic: true, color: { argb: COLORS.muted } };
            return;
          case "blank":
            return;
          case "header": {
            const labels = def.headerLabels ?? {};
            const head = (col: string, text: string, fill: string) => {
              const cell = ws.getCell(`${col}${n}`);
              cell.value = text;
              cell.font = { name: "Arial", size: 9, bold: true, color: { argb: COLORS.white } };
              cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
              cell.alignment = { horizontal: col === "A" ? "left" : "right" };
            };
            head("A", r.label ?? "", COLORS.navy);
            head("B", r.unit ?? "Units", COLORS.navy);
            histCols.forEach((c, i) => head(c, labels[c] ?? YEARS_H[i], "FF44546A"));
            projCols.forEach((c, i) => head(c, labels[c] ?? YEARS_P[i], COLORS.navy));
            for (const [c, t] of Object.entries(r.cells ?? {})) head(c, String(t), COLORS.navy);
            return;
          }
          case "section": {
            const cell = ws.getCell(`A${n}`);
            cell.value = r.label;
            cell.font = { name: "Arial", size: 9, bold: true, color: { argb: COLORS.sectionText } };
            const lastCol = def.widths && Object.keys(def.widths).length ? Object.keys(widths).sort().pop()! : "J";
            for (let c = "A".charCodeAt(0); c <= lastCol.charCodeAt(0); c++)
              ws.getCell(`${String.fromCharCode(c)}${n}`).border = { bottom: { style: "thin", color: { argb: COLORS.navy } } };
            return;
          }
        }
        if (r.label) {
          const a = ws.getCell(`A${n}`);
          a.value = r.label;
          a.font = { name: "Arial", size: 9, bold: r.total || r.bold, color: { argb: COLORS.calc } };
          if (r.indent) a.alignment = { indent: r.indent };
        }
        if (r.unit) {
          const b = ws.getCell(`B${n}`);
          b.value = r.unit;
          b.font = { name: "Arial", size: 8, color: { argb: COLORS.muted } };
          b.alignment = { horizontal: "right" };
        }
        if (r.single) put("C", r.single(), r.fmt);
        if (r.hist) histCols.forEach((c, i) => put(c, r.hist!({ col: c, prev: prevCol(c), i, t: i - histCols.length + 1 }), r.fmt));
        if (r.proj) projCols.forEach((c, i) => put(c, r.proj!({ col: c, prev: prevCol(c), i, t: i + 1 }), r.fmt));
        for (const [c, v] of Object.entries(r.cells ?? {})) put(c, v, r.cellFmt?.[c] ?? r.fmt);
        // historical shading on data rows
        histCols.forEach((c) => {
          const cell = ws.getCell(`${c}${n}`);
          if (cell.value !== null && cell.value !== undefined) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.histFill } };
        });
      });
      for (const [i, r] of def.rows.entries()) {
        if (r.name) wb.definedNames.add(`${this.sheetRef(def.key)}!$C$${i + 1}`, r.name);
      }
    }
    return wb;
  }
}
