import type { Scalar } from "./formula/types";

export interface CellData {
  /** Cached (or computed) value. */
  v: Scalar;
  /** Formula text without leading "=". */
  f?: string;
  /** Index into WorkbookModel.styles */
  s?: number;
  /** Array formula range, if this cell is the anchor of a legacy CSE / dynamic array formula. */
  arrayRef?: string;
  /** Part of a native What-If data table (TABLE()); values are cached only. */
  dataTable?: boolean;
}

export interface SheetModel {
  name: string;
  path: string;
  state: "visible" | "hidden" | "veryHidden";
  cells: Map<string, CellData>;
  maxRow: number;
  maxCol: number;
  colWidths: Record<number, number>;
  rowHeights: Record<number, number>;
  frozen?: { rows: number; cols: number };
  merges: string[];
  hasDrawing: boolean;
  isProtected: boolean;
  tabColor?: string;
}

export interface StyleInfo {
  numFmt: string;
  fontColor?: string; // ARGB hex, e.g. FF0000FF
  bold?: boolean;
  italic?: boolean;
  fill?: string;
  hAlign?: string;
  indent?: number;
  borderBottom?: boolean;
  borderTop?: boolean;
}

export interface DefinedName {
  name: string;
  ref: string;
  localSheet?: string;
  hidden?: boolean;
}

export type FeatureSeverity = "info" | "warning" | "blocking";

export interface CompatibilityIssue {
  code: string;
  severity: FeatureSeverity;
  message: string;
  cells?: string[];
}

export interface CompatibilityReport {
  supported: boolean;
  issues: CompatibilityIssue[];
  stats: {
    sheets: number;
    hiddenSheets: number;
    cells: number;
    formulaCells: number;
    sharedFormulaCells: number;
    arrayFormulaCells: number;
    namedRanges: number;
    crossSheetFormulas: number;
    charts: number;
    tables: number;
    pivotTables: number;
    functionsUsed: string[];
    unsupportedFunctions: string[];
  };
  calc: { fullCalcOnLoad: boolean; iterate: boolean; calcMode?: string };
}

export interface WorkbookModel {
  fileName: string;
  sheets: SheetModel[];
  names: DefinedName[];
  styles: StyleInfo[];
  calc: { fullCalcOnLoad: boolean; iterate: boolean; calcMode?: string };
  report: CompatibilityReport;
}

export const sheetByName = (wb: WorkbookModel, name: string) =>
  wb.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
