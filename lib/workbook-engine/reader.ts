import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import { shiftFormula } from "./formula/tokenizer";
import { parseFormula, collectFunctions } from "./formula/parser";
import { ADDIN_FUNCTION_PATTERNS, DYNAMIC_ARRAY_FUNCTIONS, SUPPORTED_FUNCTIONS, VOLATILE_FUNCTIONS } from "./formula/functions";
import { ExcelError, parseA1, toA1, type ErrorCode, type Scalar } from "./formula/types";
import { BUILTIN_FORMATS } from "./format";
import type { CellData, CompatibilityIssue, CompatibilityReport, DefinedName, SheetModel, StyleInfo, WorkbookModel } from "./model";

export const LIMITS = {
  maxFileBytes: 25 * 1024 * 1024,
  maxUncompressedBytes: 250 * 1024 * 1024,
  maxEntries: 5000,
  maxCompressionRatio: 120,
  maxCells: 750_000,
};

export class WorkbookReadError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
  }
}

const ARRAY_TAGS = new Set([
  "sheet",
  "definedName",
  "si",
  "r",
  "xf",
  "font",
  "fill",
  "numFmt",
  "col",
  "row",
  "c",
  "mergeCell",
  "Relationship",
  "Override",
  "pane",
  "border",
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  textNodeName: "#text",
  isArray: (name) => ARRAY_TAGS.has(name),
  processEntities: true,
  htmlEntities: false,
});

function parseXml(xml: string): any {
  if (/<!DOCTYPE/i.test(xml.slice(0, 2048))) throw new WorkbookReadError("XML DOCTYPE declarations are not permitted", "xml_doctype");
  return parser.parse(xml);
}

const text = (node: any): string => {
  if (node === undefined || node === null) return "";
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node === "object") return node["#text"] ?? "";
  return String(node);
};

function resolvePath(base: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

function checkZipSafety(zip: JSZip, byteLength: number) {
  const entries = Object.values(zip.files);
  if (entries.length > LIMITS.maxEntries) throw new WorkbookReadError("Workbook package has too many entries", "zip_entries");
  let total = 0;
  for (const e of entries) {
    const size = (e as any)._data?.uncompressedSize ?? 0;
    total += size;
    if (e.name.includes("..")) throw new WorkbookReadError("Workbook package contains unsafe paths", "zip_path");
  }
  if (total > LIMITS.maxUncompressedBytes) throw new WorkbookReadError("Workbook expands beyond the permitted size", "zip_bomb");
  if (byteLength > 0 && total / byteLength > LIMITS.maxCompressionRatio)
    throw new WorkbookReadError("Workbook compression ratio exceeds safety limits", "zip_bomb");
}

function argbFromColor(c: any, theme?: string[]): string | undefined {
  if (!c) return undefined;
  if (c["@_rgb"]) return String(c["@_rgb"]).toUpperCase();
  if (c["@_theme"] !== undefined && theme) return theme[Number(c["@_theme"])];
  if (c["@_indexed"] !== undefined) {
    const idx = Number(c["@_indexed"]);
    const map: Record<number, string> = { 8: "FF000000", 9: "FFFFFFFF", 10: "FFFF0000", 12: "FF0000FF", 17: "FF008000", 64: undefined as any };
    return map[idx];
  }
  return undefined;
}

function parseStyles(xml: string | null): StyleInfo[] {
  if (!xml) return [{ numFmt: "General" }];
  const doc = parseXml(xml).styleSheet ?? {};
  const fmts: Record<number, string> = { ...BUILTIN_FORMATS };
  for (const nf of doc.numFmts?.numFmt ?? []) fmts[Number(nf["@_numFmtId"])] = nf["@_formatCode"];
  const fonts = (doc.fonts?.font ?? []).map((f: any) => ({
    color: argbFromColor(f.color),
    bold: f.b !== undefined && f.b?.["@_val"] !== "0",
    italic: f.i !== undefined && f.i?.["@_val"] !== "0",
  }));
  const fills = (doc.fills?.fill ?? []).map((f: any) => {
    const p = f.patternFill;
    if (!p || p["@_patternType"] === "none" || !p["@_patternType"]) return undefined;
    return argbFromColor(p.fgColor);
  });
  const borders = (doc.borders?.border ?? []).map((b: any) => ({
    bottom: !!b.bottom?.["@_style"],
    top: !!b.top?.["@_style"],
  }));
  return (doc.cellXfs?.xf ?? [{}]).map((x: any) => {
    const font = fonts[Number(x["@_fontId"] ?? 0)] ?? {};
    const border = borders[Number(x["@_borderId"] ?? 0)] ?? {};
    return {
      numFmt: fmts[Number(x["@_numFmtId"] ?? 0)] ?? "General",
      fontColor: font.color,
      bold: font.bold || undefined,
      italic: font.italic || undefined,
      fill: fills[Number(x["@_fillId"] ?? 0)],
      hAlign: x.alignment?.["@_horizontal"],
      indent: x.alignment?.["@_indent"] ? Number(x.alignment["@_indent"]) : undefined,
      borderBottom: border.bottom || undefined,
      borderTop: border.top || undefined,
    } satisfies StyleInfo;
  });
}

function parseSharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const doc = parseXml(xml).sst ?? {};
  return (doc.si ?? []).map((si: any) => (si.t !== undefined ? text(si.t) : (si.r ?? []).map((r: any) => text(r.t)).join("")));
}

const ERROR_CODES: ErrorCode[] = ["#DIV/0!", "#N/A", "#NAME?", "#NUM!", "#REF!", "#VALUE!", "#NULL!", "#CALC!"];

function parseSheet(xml: string, name: string, path: string, state: SheetModel["state"], sst: string[]) {
  const doc = parseXml(xml).worksheet ?? {};
  const cells = new Map<string, CellData>();
  const shared = new Map<string, { formula: string; row: number; col: number }>();
  const pendingShared: { addr: string; si: string; row: number; col: number }[] = [];
  let maxRow = 0;
  let maxCol = 0;
  let sharedCount = 0;
  let arrayCount = 0;
  const rowHeights: Record<number, number> = {};
  for (const row of doc.sheetData?.row ?? []) {
    const rIdx = Number(row["@_r"]);
    if (row["@_ht"] && row["@_customHeight"]) rowHeights[rIdx] = Number(row["@_ht"]);
    let colCursor = 0;
    for (const c of row.c ?? []) {
      let r = rIdx;
      let col: number;
      if (c["@_r"]) {
        const p = parseA1(c["@_r"]);
        r = p.row;
        col = p.col;
      } else col = colCursor + 1;
      colCursor = col;
      const addr = toA1(r, col);
      const t = c["@_t"];
      const rawV = c.v !== undefined ? text(c.v) : undefined;
      let v: Scalar = null;
      if (t === "s") v = rawV !== undefined ? sst[Number(rawV)] ?? "" : null;
      else if (t === "str") v = rawV ?? "";
      else if (t === "inlineStr") v = c.is ? (c.is.t !== undefined ? text(c.is.t) : (c.is.r ?? []).map((x: any) => text(x.t)).join("")) : "";
      else if (t === "b") v = rawV === "1";
      else if (t === "e") v = new ExcelError((ERROR_CODES.find((e) => e === rawV) ?? "#VALUE!") as ErrorCode);
      else if (rawV !== undefined && rawV !== "") v = Number(rawV);
      const cell: CellData = { v };
      if (c["@_s"] !== undefined) cell.s = Number(c["@_s"]);
      const f = c.f;
      if (f !== undefined) {
        const fText = text(f);
        const ft = typeof f === "object" ? f["@_t"] : undefined;
        if (ft === "shared") {
          sharedCount++;
          const si = f["@_si"];
          if (fText) shared.set(si, { formula: fText, row: r, col });
          if (fText) cell.f = fText;
          else pendingShared.push({ addr, si, row: r, col });
        } else if (ft === "array") {
          arrayCount++;
          cell.f = fText;
          cell.arrayRef = f["@_ref"];
        } else if (ft === "dataTable") {
          cell.dataTable = true;
        } else if (fText) cell.f = fText;
      }
      if (v !== null || cell.f || cell.s !== undefined || pendingShared.at(-1)?.addr === addr) {
        cells.set(addr, cell);
        if (v !== null || cell.f || pendingShared.at(-1)?.addr === addr) {
          maxRow = Math.max(maxRow, r);
          maxCol = Math.max(maxCol, col);
        }
      }
    }
  }
  for (const p of pendingShared) {
    const master = shared.get(p.si);
    const cell = cells.get(p.addr);
    if (!master || !cell) continue;
    try {
      cell.f = shiftFormula(master.formula, p.row - master.row, p.col - master.col);
    } catch {
      cell.f = master.formula;
    }
  }
  const colWidths: Record<number, number> = {};
  for (const col of doc.cols?.col ?? []) {
    const min = Number(col["@_min"]);
    const max = Math.min(Number(col["@_max"]), min + 200);
    for (let i = min; i <= max; i++) colWidths[i] = col["@_hidden"] === "1" ? 0 : Number(col["@_width"] ?? 9.14);
  }
  let frozen: SheetModel["frozen"];
  const pane = doc.sheetViews?.sheetView?.pane?.[0] ?? doc.sheetViews?.sheetView?.[0]?.pane?.[0];
  if (pane && (pane["@_state"] === "frozen" || pane["@_state"] === "frozenSplit"))
    frozen = { rows: Number(pane["@_ySplit"] ?? 0), cols: Number(pane["@_xSplit"] ?? 0) };
  const merges = (doc.mergeCells?.mergeCell ?? []).map((m: any) => m["@_ref"] as string);
  const sheet: SheetModel = {
    name,
    path,
    state,
    cells,
    maxRow,
    maxCol,
    colWidths,
    rowHeights,
    frozen,
    merges,
    hasDrawing: doc.drawing !== undefined,
    isProtected: doc.sheetProtection !== undefined && doc.sheetProtection?.["@_sheet"] !== "0",
    tabColor: doc.sheetPr?.tabColor?.["@_rgb"],
  };
  return { sheet, sharedCount, arrayCount };
}

/** Read an XLSX package into an in-memory workbook model and a compatibility report. Never executes macros. */
export async function readWorkbook(data: ArrayBuffer | Uint8Array, fileName = "workbook.xlsx"): Promise<WorkbookModel> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength > LIMITS.maxFileBytes) throw new WorkbookReadError("Workbook exceeds the 25 MB upload limit", "file_size");
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0)
    throw new WorkbookReadError(
      "This file is an encrypted (password-protected) or legacy .xls workbook. Remove the open password and save as .xlsx.",
      "encrypted_or_xls",
    );
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new WorkbookReadError("File is not an XLSX (Office Open XML) package", "not_xlsx");
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new WorkbookReadError("Workbook package could not be opened", "corrupt");
  }
  checkZipSafety(zip, bytes.byteLength);
  const read = async (p: string) => (zip.file(p) ? await zip.file(p)!.async("string") : null);

  const issues: CompatibilityIssue[] = [];
  const contentTypes = (await read("[Content_Types].xml")) ?? "";
  const rootRels = parseXml((await read("_rels/.rels")) ?? "<Relationships/>");
  const wbRel = (rootRels.Relationships?.Relationship ?? []).find((r: any) => String(r["@_Type"]).endsWith("/officeDocument"));
  const wbPath = wbRel ? resolvePath("", wbRel["@_Target"]) : "xl/workbook.xml";
  const wbXml = await read(wbPath);
  if (!wbXml) throw new WorkbookReadError("Workbook part not found", "corrupt");
  const wb = parseXml(wbXml).workbook ?? {};
  const relsXml = await read(resolvePath(wbPath, "_rels/" + wbPath.split("/").pop() + ".rels"));
  const rels: Record<string, string> = {};
  for (const r of parseXml(relsXml ?? "<Relationships/>").Relationships?.Relationship ?? [])
    rels[r["@_Id"]] = resolvePath(wbPath, r["@_Target"]);

  const sst = parseSharedStrings(await read(Object.values(rels).find((p) => p.endsWith("sharedStrings.xml")) ?? "xl/sharedStrings.xml"));
  const styles = parseStyles(await read(Object.values(rels).find((p) => p.endsWith("styles.xml")) ?? "xl/styles.xml"));

  const sheets: SheetModel[] = [];
  let shared = 0;
  let arrays = 0;
  for (const s of wb.sheets?.sheet ?? []) {
    const rid = s["@_r:id"] ?? s["@_id"];
    const path = rels[rid];
    if (!path || !path.includes("worksheets")) {
      issues.push({ code: "chartsheet", severity: "info", message: `Sheet "${s["@_name"]}" is a chart or dialog sheet and is not displayed.` });
      continue;
    }
    const xml = await read(path);
    if (!xml) continue;
    const { sheet, sharedCount, arrayCount } = parseSheet(
      xml,
      String(s["@_name"]),
      path,
      (s["@_state"] as SheetModel["state"]) ?? "visible",
      sst,
    );
    shared += sharedCount;
    arrays += arrayCount;
    sheets.push(sheet);
  }

  const sheetIdxName = (i: number) => String(wb.sheets?.sheet?.[i]?.["@_name"] ?? "");
  const names: DefinedName[] = (wb.definedNames?.definedName ?? []).map((d: any) => ({
    name: String(d["@_name"]),
    ref: text(d),
    localSheet: d["@_localSheetId"] !== undefined ? sheetIdxName(Number(d["@_localSheetId"])) : undefined,
    hidden: d["@_hidden"] === "1" || undefined,
  }));

  const calcPr = wb.calcPr ?? {};
  const calc = {
    fullCalcOnLoad: calcPr["@_fullCalcOnLoad"] === "1",
    iterate: calcPr["@_iterate"] === "1" || calcPr["@_iterate"] === "true",
    calcMode: calcPr["@_calcMode"],
  };

  // ---- compatibility analysis ----
  const files = Object.keys(zip.files);
  if (files.some((f) => /vbaProject\.bin$/i.test(f)) || /macroEnabled/i.test(contentTypes))
    issues.push({ code: "macros", severity: "warning", message: "Workbook contains VBA macros. Macros are never executed; formulas that depend on macro output will not update." });
  const ext = files.filter((f) => /externalLinks\/externalLink\d+\.xml$/.test(f));
  if (ext.length) issues.push({ code: "external_links", severity: "warning", message: `${ext.length} external workbook link(s). External references evaluate to #REF! and are never fetched.` });
  if (files.some((f) => /connections\.xml$|queryTables\//.test(f)))
    issues.push({ code: "data_connections", severity: "warning", message: "External data connections / query tables detected. They are not refreshed." });
  if (wb.workbookProtection) issues.push({ code: "workbook_protection", severity: "info", message: "Workbook structure is protected. Viewing is supported; protection is preserved on export." });
  const protectedSheets = sheets.filter((s) => s.isProtected).map((s) => s.name);
  if (protectedSheets.length) issues.push({ code: "sheet_protection", severity: "info", message: `Protected sheets: ${protectedSheets.join(", ")}. Edits are limited to cells you confirm as inputs.` });
  if (calc.iterate) issues.push({ code: "iterative_calc", severity: "blocking", message: "Iterative calculation is enabled (likely intentional circular references). Circular chains are not solved by this engine." });
  if (calc.calcMode === "manual") issues.push({ code: "manual_calc", severity: "info", message: "Workbook is set to manual calculation. Exports set full recalculation on open." });
  const charts = files.filter((f) => /charts\/chart\d+\.xml$/.test(f)).length;
  const tables = files.filter((f) => /tables\/table\d+\.xml$/.test(f)).length;
  const pivots = files.filter((f) => /pivotTables\/pivotTable\d+\.xml$/.test(f)).length;
  if (charts) issues.push({ code: "charts", severity: "info", message: `${charts} embedded chart(s) are preserved on export but not rendered in the viewer.` });
  if (pivots) issues.push({ code: "pivots", severity: "warning", message: `${pivots} pivot table(s) are preserved but not recalculated.` });

  const used = new Set<string>();
  const unsupported = new Map<string, string[]>();
  const addins = new Map<string, string[]>();
  const dyn: string[] = [];
  const volatile: string[] = [];
  const parseErrors: string[] = [];
  const dataTables: string[] = [];
  let formulaCells = 0;
  let crossSheet = 0;
  let cellsTotal = 0;
  for (const sh of sheets) {
    for (const [addr, c] of sh.cells) {
      cellsTotal++;
      if (c.dataTable) dataTables.push(`${sh.name}!${addr}`);
      if (!c.f) continue;
      formulaCells++;
      if (/!/.test(c.f)) crossSheet++;
      let fns: Set<string>;
      try {
        fns = collectFunctions(parseFormula(c.f));
      } catch {
        parseErrors.push(`${sh.name}!${addr}`);
        continue;
      }
      for (const fn of fns) {
        used.add(fn);
        const vendor = ADDIN_FUNCTION_PATTERNS.find((p) => p.re.test(fn) || p.re.test(fn.replace(/^_XLL\./, "")))?.vendor;
        if (vendor) addins.set(vendor, [...(addins.get(vendor) ?? []), `${sh.name}!${addr}`]);
        else if (DYNAMIC_ARRAY_FUNCTIONS.has(fn)) dyn.push(`${sh.name}!${addr}`);
        else if (!SUPPORTED_FUNCTIONS.has(fn)) unsupported.set(fn, [...(unsupported.get(fn) ?? []), `${sh.name}!${addr}`]);
        if (VOLATILE_FUNCTIONS.has(fn)) volatile.push(`${sh.name}!${addr}`);
      }
    }
  }
  if (cellsTotal > LIMITS.maxCells) throw new WorkbookReadError("Workbook exceeds the supported cell count", "too_many_cells");
  for (const [vendor, cells] of addins)
    issues.push({ code: "addin_functions", severity: "warning", message: `${vendor} add-in formulas (${cells.length}) require the vendor terminal. Cached values are shown and treated as hardcoded data.`, cells: cells.slice(0, 50) });
  if (dyn.length) issues.push({ code: "dynamic_arrays", severity: "warning", message: `Dynamic-array functions in ${dyn.length} cell(s) are not supported.`, cells: dyn.slice(0, 50) });
  for (const [fn, cells] of unsupported)
    issues.push({ code: "unsupported_function", severity: "warning", message: `Function ${fn} is not supported by the calculation engine (${cells.length} cell(s)); cached values are kept.`, cells: cells.slice(0, 50) });
  if (volatile.length) issues.push({ code: "volatile", severity: "info", message: `Volatile functions (OFFSET/INDIRECT/TODAY) in ${volatile.length} cell(s); dependency tracing may be incomplete.`, cells: volatile.slice(0, 50) });
  if (parseErrors.length) issues.push({ code: "parse_error", severity: "warning", message: `${parseErrors.length} formula(s) could not be parsed; cached values are kept.`, cells: parseErrors.slice(0, 50) });
  if (dataTables.length) issues.push({ code: "data_table", severity: "warning", message: `Native Excel data table (What-If) cells: ${dataTables.length}. They show cached values only; use the Sensitivity tab for recalculated grids.`, cells: dataTables.slice(0, 50) });
  if (arrays) issues.push({ code: "array_formulas", severity: "info", message: `${arrays} legacy array formula(s); only the anchor cell result is evaluated.` });

  const report: CompatibilityReport = {
    supported: !issues.some((i) => i.severity === "blocking"),
    issues,
    stats: {
      sheets: sheets.length,
      hiddenSheets: sheets.filter((s) => s.state !== "visible").length,
      cells: cellsTotal,
      formulaCells,
      sharedFormulaCells: shared,
      arrayFormulaCells: arrays,
      namedRanges: names.length,
      crossSheetFormulas: crossSheet,
      charts,
      tables,
      pivotTables: pivots,
      functionsUsed: [...used].sort(),
      unsupportedFunctions: [...unsupported.keys(), ...dyn.length ? ["(dynamic arrays)"] : []],
    },
    calc,
  };
  return { fileName, sheets, names, styles, calc, report };
}
