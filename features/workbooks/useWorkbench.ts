"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { openSession, type WorkbookSession } from "@/lib/workbook-engine/session";
import { useWorkspace } from "@/lib/store/workspace";
import type { MappedAssumption } from "@/lib/store/types";
import type { RecalcResult } from "@/lib/workbook-engine/engine";

export interface EditEntry {
  key: string;
  from: number | null;
  to: number | null; // null = reset to original
  at: string;
}

/** Workbench state: overrides on top of the immutable original, with undo/redo and recalc status. */
export function useWorkbench(id: string) {
  const [session, setSession] = useState<WorkbookSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [undo, setUndo] = useState<EditEntry[]>([]);
  const [redo, setRedo] = useState<EditEntry[]>([]);
  const [lastCalc, setLastCalc] = useState<RecalcResult | null>(null);
  const mapping = useWorkspace((s) => s.mappings.find((m) => m.workbookId === id));

  useEffect(() => {
    let alive = true;
    setSession(null);
    setError(null);
    openSession(id)
      .then((s) => {
        if (!alive) return;
        // restore a clean engine for this page view
        s.engine.clearInputs();
        setLastCalc(s.engine.recalc());
        setSession(s);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [id]);

  const recalc = useCallback(() => {
    if (!session) return;
    setLastCalc(session.engine.recalc());
    setRev((r) => r + 1);
  }, [session]);

  const apply = useCallback(
    (key: string, value: number | null, record = true) => {
      if (!session) return;
      const before = session.engine.getOverrides()[key];
      const from = typeof before === "number" ? before : null;
      if (value === null) session.engine.clearInput(key);
      else session.engine.setInput(key, value);
      if (record) {
        setUndo((u) => [...u, { key, from, to: value, at: new Date().toISOString() }]);
        setRedo([]);
      }
      recalc();
    },
    [session, recalc],
  );

  const setMany = useCallback(
    (edits: Record<string, number>, replace = true) => {
      if (!session) return;
      const prev = session.engine.getOverrides();
      if (replace) session.engine.clearInputs();
      session.engine.setInputs(edits);
      setUndo((u) => [...u, ...Object.keys({ ...prev, ...edits }).map((k) => ({ key: k, from: typeof prev[k] === "number" ? (prev[k] as number) : null, to: edits[k] ?? null, at: new Date().toISOString() }))]);
      setRedo([]);
      recalc();
    },
    [session, recalc],
  );

  const doUndo = useCallback(() => {
    if (!session || !undo.length) return;
    const last = undo[undo.length - 1];
    if (last.from === null) session.engine.clearInput(last.key);
    else session.engine.setInput(last.key, last.from);
    setUndo((u) => u.slice(0, -1));
    setRedo((r) => [...r, last]);
    recalc();
  }, [session, undo, recalc]);

  const doRedo = useCallback(() => {
    if (!session || !redo.length) return;
    const e = redo[redo.length - 1];
    if (e.to === null) session.engine.clearInput(e.key);
    else session.engine.setInput(e.key, e.to);
    setRedo((r) => r.slice(0, -1));
    setUndo((u) => [...u, e]);
    recalc();
  }, [session, redo, recalc]);

  const resetAll = useCallback(() => {
    if (!session) return;
    session.engine.clearInputs();
    setUndo([]);
    setRedo([]);
    recalc();
  }, [session, recalc]);

  /** Confirmed mapping if the analyst saved one, else high-confidence detections (unconfirmed). */
  const assumptions: MappedAssumption[] = useMemo(() => {
    if (mapping) return mapping.assumptions;
    if (!session) return [];
    return session.assumptions
      .filter((a) => !a.isHistorical && a.confidence >= 0.5)
      .map((a) => ({ key: a.key, label: a.label, period: a.period, category: a.category, valueType: a.valueType, original: a.original, min: a.min, max: a.max, step: a.step, confirmed: false, source: "heuristic" as const, confidence: a.confidence, namedRange: a.namedRange }));
  }, [mapping, session]);

  const overrides = session ? session.engine.getOverrides() : {};
  return { session, error, rev, apply, setMany, undo, redo, doUndo, doRedo, resetAll, lastCalc, assumptions, mapping, overrides, recalc };
}

export type Workbench = ReturnType<typeof useWorkbench>;
