"use client";
import { useMemo } from "react";
import type { WorkbookEngine } from "@/lib/workbook-engine/engine";
import type { Scalar } from "@/lib/workbook-engine/formula/types";
import { isError } from "@/lib/workbook-engine/formula/types";
import { formatValue } from "@/lib/workbook-engine/format";
import { fmtNum, fmtPct, fmtX } from "@/lib/format";
import type { MappedAssumption } from "@/lib/store/types";
import type { Workbench } from "./useWorkbench";

/** Values of keys with NO analyst overrides (original model), restoring overrides afterwards. */
export function baselineValues(engine: WorkbookEngine, keys: string[]): Record<string, Scalar> {
  const saved = engine.getOverrides();
  engine.clearInputs();
  engine.recalc();
  const out = Object.fromEntries(keys.map((k) => [k, engine.get(k)]));
  engine.setInputs(saved);
  engine.recalc();
  return out;
}

export function useBaseline(wb: Workbench) {
  const s = wb.session;
  return useMemo(() => {
    if (!s) return {} as Record<string, Scalar>;
    const keys = [...s.headline.map((h) => h.key), ...s.series.flatMap((x) => x.points.map((p) => p.key))];
    return baselineValues(s.engine, keys);
  }, [s]);
}

export function fmtAssumption(v: number | null | undefined, a: Pick<MappedAssumption, "valueType">): string {
  if (v === null || v === undefined) return "—";
  if (a.valueType === "percent") return fmtPct(v, 2);
  if (a.valueType === "multiple") return fmtX(v, 2);
  if (a.valueType === "integer") return fmtNum(v, 0);
  return fmtNum(v, Math.abs(v) >= 100 ? 1 : 2);
}

export function fmtCell(engine: WorkbookEngine, key: string, v: Scalar): string {
  const i = key.lastIndexOf("!");
  const sheet = engine.sheet(key.slice(0, i));
  const cell = sheet?.cells.get(key.slice(i + 1));
  const fmt = cell?.s !== undefined ? engine.wb.styles[cell.s]?.numFmt : undefined;
  if (isError(v)) return v.code;
  return formatValue(v, fmt).trim();
}

export function delta(a: Scalar, b: Scalar): number | null {
  return typeof a === "number" && typeof b === "number" && a !== 0 ? b / a - 1 : null;
}
