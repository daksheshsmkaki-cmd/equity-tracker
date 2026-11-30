import JSZip from "jszip";
import { isError, splitKey, type Scalar } from "./formula/types";
import type { WorkbookModel } from "./model";

export interface CellEdit {
  sheet: string;
  addr: string;
  value: number | string | boolean;
}

export interface PatchOptions {
  /** Computed values (by "Sheet!A1") written into formula cells' cached <v> so previewers show updated numbers. */
  computed?: Map<string, Scalar> | ((key: string) => Scalar);
  /** Force Excel to fully recalculate when the file is opened (default true). */
  fullCalcOnLoad?: boolean;
}

export interface PatchResult {
  bytes: Uint8Array;
  editedCells: string[];
  updatedCachedValues: number;
  warnings: string[];
}

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function valueXml(v: number | string | boolean): { t?: string; inner: string } {
  if (typeof v === "number") return { inner: `<v>${Number.isFinite(v) ? String(v) : "0"}</v>` };
  if (typeof v === "boolean") return { t: "b", inner: `<v>${v ? 1 : 0}</v>` };
  return { t: "inlineStr", inner: `<is><t>${escapeXml(v)}</t></is>` };
}

function setAttr(openTag: string, name: string, value: string | undefined): string {
  const re = new RegExp(`\\s${name}="[^"]*"`);
  if (value === undefined) return openTag.replace(re, "");
  if (re.test(openTag)) return openTag.replace(re, ` ${name}="${value}"`);
  return openTag.replace(/^<c\b/, `<c ${name}="${value}"`);
}

/**
 * Apply approved input edits to the ORIGINAL xlsx package without rebuilding it.
 * Only the targeted <c> elements, cached formula results and calcPr are touched; every other
 * part (styles, charts, names, tables, column widths, drawings) is carried over byte-for-byte.
 */
export async function patchWorkbook(
  original: ArrayBuffer | Uint8Array,
  model: WorkbookModel,
  edits: CellEdit[],
  options: PatchOptions = {},
): Promise<PatchResult> {
  const zip = await JSZip.loadAsync(original);
  const warnings: string[] = [];
  const editedCells: string[] = [];
  let updatedCachedValues = 0;
  const bySheet = new Map<string, CellEdit[]>();
  for (const e of edits) {
    const sh = model.sheets.find((s) => s.name.toLowerCase() === e.sheet.toLowerCase());
    if (!sh) {
      warnings.push(`Sheet ${e.sheet} not found; edit to ${e.addr} skipped`);
      continue;
    }
    if (sh.cells.get(e.addr)?.f) {
      warnings.push(`${e.sheet}!${e.addr} contains a formula and was not overwritten`);
      continue;
    }
    if (!bySheet.has(sh.path)) bySheet.set(sh.path, []);
    bySheet.get(sh.path)!.push({ ...e, sheet: sh.name });
  }
  const getComputed =
    typeof options.computed === "function"
      ? options.computed
      : options.computed
        ? (k: string) => (options.computed as Map<string, Scalar>).get(k) ?? null
        : null;

  for (const sheet of model.sheets) {
    const sheetEdits = bySheet.get(sheet.path) ?? [];
    if (!sheetEdits.length && !getComputed) continue;
    const file = zip.file(sheet.path);
    if (!file) continue;
    let xml = await file.async("string");

    for (const e of sheetEdits) {
      const cellRe = new RegExp(`<c\\b[^>]*\\br="${escapeRe(e.addr)}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`);
      const m = cellRe.exec(xml);
      const { t, inner } = valueXml(e.value);
      if (m) {
        const openTag = /^<c\b[^>]*?(?=\/?>)/.exec(m[0])![0];
        let tag = setAttr(openTag, "t", t);
        tag = tag.replace(/\s+$/, "");
        xml = xml.slice(0, m.index) + `${tag}>${inner}</c>` + xml.slice(m.index + m[0].length);
        editedCells.push(`${sheet.name}!${e.addr}`);
      } else {
        warnings.push(`${sheet.name}!${e.addr} not found in package (empty cell); edit skipped`);
      }
    }

    if (getComputed) {
      xml = xml.replace(/<c\b([^>/]*)>([\s\S]*?)<\/c>/g, (whole, attrs: string, body: string) => {
        if (!body.includes("<f")) return whole;
        const r = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
        if (!r) return whole;
        const val = getComputed(`${sheet.name}!${r}`);
        if (val === null || val === undefined) return whole;
        let newAttrs = attrs;
        let vXml: string;
        if (typeof val === "number") {
          newAttrs = newAttrs.replace(/\st="[^"]*"/, "");
          vXml = `<v>${val}</v>`;
        } else if (typeof val === "boolean") {
          newAttrs = /\st="/.test(newAttrs) ? newAttrs.replace(/\st="[^"]*"/, ' t="b"') : newAttrs + ' t="b"';
          vXml = `<v>${val ? 1 : 0}</v>`;
        } else if (isError(val)) {
          newAttrs = /\st="/.test(newAttrs) ? newAttrs.replace(/\st="[^"]*"/, ' t="e"') : newAttrs + ' t="e"';
          vXml = `<v>${val.code === "#CIRC!" ? "#VALUE!" : val.code}</v>`;
        } else {
          newAttrs = /\st="/.test(newAttrs) ? newAttrs.replace(/\st="[^"]*"/, ' t="str"') : newAttrs + ' t="str"';
          vXml = `<v>${escapeXml(val)}</v>`;
        }
        const newBody = /<v>[\s\S]*?<\/v>|<v\/>/.test(body) ? body.replace(/<v>[\s\S]*?<\/v>|<v\/>/, vXml) : body + vXml;
        updatedCachedValues++;
        return `<c${newAttrs}>${newBody}</c>`;
      });
    }
    zip.file(sheet.path, xml);
  }

  // Force recalculation on open
  if (options.fullCalcOnLoad !== false) {
    const wbPath = Object.keys(zip.files).find((f) => /^xl\/workbook\.xml$/.test(f)) ?? "xl/workbook.xml";
    let wbXml = await zip.file(wbPath)!.async("string");
    if (/<calcPr\b/.test(wbXml)) {
      wbXml = wbXml.replace(/<calcPr\b([^>]*?)(\/?)>/, (_m, attrs: string, slash: string) => {
        const a = /fullCalcOnLoad="/.test(attrs) ? attrs.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"') : `${attrs} fullCalcOnLoad="1"`;
        return `<calcPr${a}${slash}>`;
      });
    } else if (/<\/definedNames>/.test(wbXml)) {
      wbXml = wbXml.replace("</definedNames>", '</definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/>');
    } else {
      wbXml = wbXml.replace("</sheets>", '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/>');
    }
    zip.file(wbPath, wbXml);
  }
  const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
  return { bytes, editedCells, updatedCachedValues, warnings };
}

export function editsFromOverrides(overrides: Record<string, Scalar>): CellEdit[] {
  return Object.entries(overrides)
    .filter(([, v]) => typeof v === "number" || typeof v === "string" || typeof v === "boolean")
    .map(([k, v]) => {
      const { sheet, addr } = splitKey(k);
      return { sheet, addr, value: v as number | string | boolean };
    });
}
