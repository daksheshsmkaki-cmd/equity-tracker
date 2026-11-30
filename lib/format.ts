/** Display formatting. Missing values render as "—" and are never coerced to zero. */
export const DASH = "—";

export type Unit = "USD" | "USDmm" | "USDbn" | "%" | "x" | "bps" | "USD/share" | "shares" | "count" | string;

export function fmtNum(v: number | null | undefined, digits = 1, parens = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return v < 0 ? (parens ? `(${s})` : `-${s}`) : s;
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const s = `${Math.abs(v * 100).toFixed(digits)}%`;
  return v < 0 ? `(${s})` : s;
}

export function fmtBps(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return `${v >= 0 ? "+" : ""}${v.toFixed(0)} bps`;
}

export function fmtX(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  if (v < 0) return "NM";
  return `${v.toFixed(digits)}x`;
}

export function fmtUsd(v: number | null | undefined, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  const s = `$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
  return v < 0 ? `(${s})` : s;
}

/** Scale raw USD to $ millions for statement display. */
export function fmtMm(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return DASH;
  return fmtNum(v / 1e6, digits);
}

export function fmtByUnit(v: number | null | undefined, unit: Unit, digits?: number): string {
  switch (unit) {
    case "%":
      return fmtPct(v, digits ?? 1);
    case "x":
      return fmtX(v, digits ?? 1);
    case "bps":
      return fmtBps(v);
    case "USD":
      return fmtMm(v, digits ?? 1);
    case "USDmm":
      return fmtNum(v, digits ?? 1);
    case "USD/share":
      return fmtUsd(v, digits ?? 2);
    case "shares":
      return v === null || v === undefined ? DASH : fmtNum(v / 1e6, 1);
    default:
      return fmtNum(v, digits ?? 1);
  }
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return DASH;
  const dt = new Date(d.length === 10 ? d + "T00:00:00Z" : d);
  if (isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit", timeZone: "UTC" });
}

export const signClass = (v: number | null | undefined, favorable: "up" | "down" | "neutral" = "up") => {
  if (v === null || v === undefined || v === 0 || favorable === "neutral") return "text-fg";
  const good = favorable === "up" ? v > 0 : v < 0;
  return good ? "text-pos" : "text-neg";
};

export const today = () => new Date().toISOString().slice(0, 10);

export const uid = (p = "id") => `${p}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

export function toTsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (c: string | number | null | undefined) => (c === null || c === undefined ? "" : String(c).replace(/\t|\n/g, " "));
  return [header.map(cell).join("\t"), ...rows.map((r) => r.map(cell).join("\t"))].join("\n");
}

export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (c: string | number | null | undefined) => {
    if (c === null || c === undefined) return "";
    const s = String(c);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))].join("\n");
}

export function download(name: string, data: BlobPart, type = "application/octet-stream") {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
