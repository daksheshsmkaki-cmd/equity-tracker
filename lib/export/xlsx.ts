import ExcelJS from "exceljs";

/**
 * Formatted XLSX exports (browser + Node). Every sheet carries a title, units, period labels and a
 * source note. Numbers are written as numbers with Excel formats — never JSON dumped into cells.
 */

export type ColumnFormat = "text" | "mm" | "usd" | "pct" | "x" | "int" | "num" | "date" | "bps";

export const XL_FMT: Record<ColumnFormat, string> = {
  text: "@",
  mm: '#,##0.0_);(#,##0.0);"–"_)',
  usd: '$#,##0.00_);($#,##0.00)',
  pct: '0.0%_);(0.0%);"–"_)',
  x: '0.0"x"',
  int: '#,##0_);(#,##0)',
  num: '#,##0.00_);(#,##0.00)',
  date: "yyyy-mm-dd",
  bps: '#,##0" bps";(#,##0" bps")',
};

export interface ExportColumn {
  header: string;
  format?: ColumnFormat;
  width?: number;
  /** marks forecast/projected columns for shading */
  projected?: boolean;
}

export interface ExportSheet {
  name: string;
  title: string;
  subtitle?: string;
  units?: string;
  columns: ExportColumn[];
  rows: (string | number | null | Date | { formula: string; format?: ColumnFormat })[][];
  /** per-row format override (e.g. statement rows with % rows) */
  rowFormats?: (ColumnFormat | undefined)[];
  source: string;
  notes?: string[];
  freeze?: { rows: number; cols: number };
  inputCells?: { row: number; col: number }[]; // 0-based within rows; rendered blue
}

const NAVY = "FF1F3864";

export async function buildWorkbook(sheets: ExportSheet[], meta: { title?: string } = {}): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Equity Tracker";
  wb.title = meta.title ?? "Equity Tracker export";
  wb.created = new Date();
  const used = new Set<string>();
  for (const s of sheets) {
    let name = s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet";
    while (used.has(name)) name = name.slice(0, 28) + "_" + used.size;
    used.add(name);
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", xSplit: s.freeze?.cols ?? 1, ySplit: (s.freeze?.rows ?? 0) + 5, showGridLines: false }] });
    ws.getCell("A1").value = s.title;
    ws.getCell("A1").font = { bold: true, size: 12, color: { argb: NAVY }, name: "Arial" };
    ws.getCell("A2").value = s.subtitle ?? "";
    ws.getCell("A2").font = { italic: true, size: 8, color: { argb: "FF595959" }, name: "Arial" };
    ws.getCell("A3").value = s.units ? `Units: ${s.units}` : "";
    ws.getCell("A3").font = { size: 8, color: { argb: "FF595959" }, name: "Arial" };
    const headerRow = ws.getRow(5);
    s.columns.forEach((c, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9, name: "Arial" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.projected ? NAVY : "FF44546A" } };
      cell.alignment = { horizontal: i === 0 ? "left" : "right" };
      ws.getColumn(i + 1).width = c.width ?? (i === 0 ? 38 : 13);
    });
    s.rows.forEach((r, ri) => {
      const row = ws.getRow(6 + ri);
      r.forEach((v, ci) => {
        const cell = row.getCell(ci + 1);
        const col = s.columns[ci];
        const fmt = (ci > 0 ? s.rowFormats?.[ri] : undefined) ?? col?.format;
        if (v && typeof v === "object" && !(v instanceof Date) && "formula" in v) {
          cell.value = { formula: v.formula } as ExcelJS.CellFormulaValue;
          if (v.format ?? fmt) cell.numFmt = XL_FMT[(v.format ?? fmt)!];
          cell.font = { size: 9, name: "Arial", color: { argb: "FF000000" } };
        } else {
          cell.value = v === null || v === undefined ? null : (v as any);
          if (typeof v === "number" && fmt && fmt !== "text") cell.numFmt = XL_FMT[fmt];
          if (v instanceof Date) cell.numFmt = XL_FMT.date;
          const isInput = s.inputCells?.some((p) => p.row === ri && p.col === ci);
          cell.font = { size: 9, name: "Arial", color: { argb: isInput ? "FF0000FF" : "FF000000" } };
        }
        if (col?.projected) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F7FB" } };
        if (ci > 0) cell.alignment = { horizontal: "right" };
      });
    });
    const end = 6 + s.rows.length + 1;
    ws.getCell(`A${end}`).value = `Source: ${s.source}`;
    ws.getCell(`A${end}`).font = { italic: true, size: 8, color: { argb: "FF595959" }, name: "Arial" };
    (s.notes ?? []).forEach((n, i) => {
      ws.getCell(`A${end + 1 + i}`).value = n;
      ws.getCell(`A${end + 1 + i}`).font = { size: 8, color: { argb: "FF595959" }, name: "Arial" };
    });
    ws.getCell(`A${end + 1 + (s.notes?.length ?? 0)}`).value = `Exported from Equity Tracker on ${new Date().toISOString().slice(0, 10)}`;
    ws.getCell(`A${end + 1 + (s.notes?.length ?? 0)}`).font = { size: 8, color: { argb: "FF7F7F7F" }, name: "Arial" };
  }
  return wb;
}

export async function workbookBytes(sheets: ExportSheet[], meta?: { title?: string }): Promise<Uint8Array> {
  const wb = await buildWorkbook(sheets, meta);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

export async function downloadWorkbook(fileName: string, sheets: ExportSheet[], meta?: { title?: string }) {
  const bytes = await workbookBytes(sheets, meta);
  const { download } = await import("@/lib/format");
  download(fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`, bytes as BlobPart, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
