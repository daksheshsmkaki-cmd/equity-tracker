import { ExcelError, isError, type Scalar } from "./formula/types";

/** Built-in Excel number format ids that matter for financial models. */
export const BUILTIN_FORMATS: Record<number, string> = {
  0: "General",
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  14: "m/d/yyyy",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  22: "m/d/yyyy h:mm",
  37: "#,##0_);(#,##0)",
  38: "#,##0_);[Red](#,##0)",
  39: "#,##0.00_);(#,##0.00)",
  40: "#,##0.00_);[Red](#,##0.00)",
  44: '_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)',
  49: "@",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function serialToDate(serial: number): Date {
  // Excel 1900 system; serials >= 61 are offset by the Lotus leap-year bug
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms);
}

export function dateToSerial(d: Date): number {
  return d.getTime() / 86400000 + 25569;
}

function splitSections(fmt: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c === '"') inQuote = !inQuote;
    if (c === "\\" && !inQuote) {
      cur += c + (fmt[i + 1] ?? "");
      i++;
      continue;
    }
    if (c === ";" && !inQuote) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

function isDateFormat(section: string): boolean {
  const stripped = section.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "");
  return /[dmyhs]/i.test(stripped) && !/[0#?]/.test(stripped);
}

function formatDate(serial: number, section: string): string {
  const d = serialToDate(serial);
  const Y = d.getUTCFullYear();
  const M = d.getUTCMonth();
  const D = d.getUTCDate();
  return section
    .replace(/"([^"]*)"/g, "$1")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/yyyy/gi, String(Y))
    .replace(/yy/gi, String(Y).slice(2))
    .replace(/mmmm/gi, MONTHS[M])
    .replace(/mmm/gi, MONTHS[M])
    .replace(/mm/gi, String(M + 1).padStart(2, "0"))
    .replace(/(^|[^a-z])m(?![a-z])/gi, `$1${M + 1}`)
    .replace(/dd/gi, String(D).padStart(2, "0"))
    .replace(/(^|[^a-z])d(?![a-z])/gi, `$1${D}`)
    .replace(/\\(.)/g, "$1");
}

function formatNumberSection(value: number, section: string, signHandled: boolean): string {
  // Remove color/condition blocks and padding directives
  let s = section.replace(/\[[^\]]*\]/g, "");
  s = s.replace(/_./g, (m) => (m === "_)" ? " " : ""));
  s = s.replace(/\*./g, "");
  // Extract literal text segments while keeping placeholders
  const percent = (s.replace(/"[^"]*"/g, "").match(/%/g) ?? []).length;
  let v = value * Math.pow(100, percent);
  // thousands scaling: commas directly before decimal point or end of numeric part
  const numericPart = s.replace(/"[^"]*"/g, "");
  const scaleMatch = /[0#?](,+)(?![0#?])/.exec(numericPart);
  if (scaleMatch) v = v / Math.pow(1000, scaleMatch[1].length);
  const sci = /E\+?0+/i.test(numericPart);
  const decMatch = /\.([0#?]+)/.exec(numericPart);
  const decimals = decMatch ? decMatch[1].replace(/[#?]/g, "").length : 0;
  const optionalDecimals = decMatch ? decMatch[1].length - decimals : 0;
  const useGrouping = /[0#?],[0#?]/.test(numericPart);
  const absV = signHandled ? Math.abs(v) : v;
  let numStr: string;
  if (sci) numStr = absV.toExponential(decimals).toUpperCase().replace("E+", "E+");
  else {
    numStr = Math.abs(absV).toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals + optionalDecimals,
      useGrouping,
    });
    if (absV < 0 && !signHandled) numStr = "-" + numStr;
    // a format with no integer zero ("#.00") still shows the leading zero in our renderer for legibility
  }
  // Rebuild: replace the numeric placeholder run with numStr, keep literals
  let out = "";
  let placed = false;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      const j = s.indexOf('"', i + 1);
      out += s.slice(i + 1, j < 0 ? s.length : j);
      i = j < 0 ? s.length : j + 1;
      continue;
    }
    if (c === "\\") {
      out += s[i + 1] ?? "";
      i += 2;
      continue;
    }
    if (/[0#?.,E+]/.test(c) && !(c === "+" && !/E/i.test(s[i - 1] ?? ""))) {
      if (!placed) {
        out += numStr;
        placed = true;
      }
      i++;
      continue;
    }
    if (c === "%") {
      out += "%";
      i++;
      continue;
    }
    if (c === "@") {
      i++;
      continue;
    }
    out += c;
    i++;
  }
  if (!placed) out += numStr;
  return out;
}

/** Render a cell value using an Excel number format code. Covers the formats common in financial models. */
export function formatValue(value: Scalar, fmt: string | undefined): string {
  if (value === null) return "";
  if (isError(value)) return value.code;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") {
    if (fmt && fmt.includes("@")) {
      const sections = splitSections(fmt);
      const textSec = sections[3] ?? sections.find((x) => x.includes("@")) ?? "@";
      return textSec.replace(/_./g, "").replace(/\*./g, "").replace(/"([^"]*)"/g, "$1").replace("@", value);
    }
    return value;
  }
  if (!Number.isFinite(value)) return new ExcelError("#NUM!").code;
  if (!fmt || fmt === "General") {
    if (Math.abs(value) >= 1e11 || (Math.abs(value) < 1e-9 && value !== 0)) return value.toExponential(4);
    return Number(value.toPrecision(11)).toString();
  }
  const sections = splitSections(fmt);
  let section: string;
  let signHandled = false;
  if (value > 0 || sections.length === 1) section = sections[0];
  else if (value < 0) {
    section = sections[1] ?? sections[0];
    signHandled = sections.length > 1;
  } else section = sections[2] ?? sections[0];
  if (isDateFormat(section)) return formatDate(value, section);
  // zero section like _("$"* "-"??_)
  if (value === 0 && sections.length > 2 && !/[0#]/.test(section.replace(/"[^"]*"/g, ""))) {
    return section.replace(/_./g, "").replace(/\*./g, "").replace(/"([^"]*)"/g, "$1").replace(/\?/g, "").trim();
  }
  return formatNumberSection(value, section, signHandled);
}

export function isPercentFormat(fmt: string | undefined): boolean {
  if (!fmt) return false;
  return /%/.test(splitSections(fmt)[0].replace(/"[^"]*"/g, ""));
}
