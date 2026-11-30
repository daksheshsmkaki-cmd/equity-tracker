import { fmtNum, fmtPct } from "@/lib/format";
import { isError, type Scalar } from "@/lib/workbook-engine/formula/types";

/** Compact value formatting for proposal cards (rates as %, large values with separators). */
export function fmtVal(v: Scalar | undefined): string {
  if (v === null || v === undefined) return "—";
  if (isError(v)) return v.code;
  if (typeof v !== "number") return String(v);
  if (Math.abs(v) < 1.5 && !Number.isInteger(v)) return fmtPct(v, 2);
  if (Math.abs(v) >= 1000) return fmtNum(v, 1);
  return fmtNum(v, 2);
}
