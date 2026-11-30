"use client";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Search } from "lucide-react";
import type { Workbench } from "./useWorkbench";
import { formatValue } from "@/lib/workbook-engine/format";
import { indexToCol, isError, parseA1, toA1 } from "@/lib/workbook-engine/formula/types";
import { isHistoricalPeriod, periodFor } from "@/lib/workbook-engine/analysis";
import { cx, toast } from "@/components/ui";

const ROW_H = 20;
const HEAD_W = 44;
const pxWidth = (w: number | undefined) => (w === 0 ? 0 : Math.max(36, Math.round((w ?? 9.14) * 7 + 5)));

function lum(argb?: string) {
  if (!argb || argb.length < 8) return 1;
  const r = parseInt(argb.slice(2, 4), 16);
  const g = parseInt(argb.slice(4, 6), 16);
  const b = parseInt(argb.slice(6, 8), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export function GridViewer({ wb, sheetName, onSheet, selected, onSelect, editableKeys }: { wb: Workbench; sheetName: string; onSheet: (s: string) => void; selected: string | null; onSelect: (key: string) => void; editableKeys: Set<string> }) {
  const engine = wb.session!.engine;
  const sheet = engine.sheet(sheetName) ?? engine.wb.sheets[0];
  const parent = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [find, setFind] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const rows = Math.max(sheet.maxRow + 5, 40);
  const cols = Math.max(sheet.maxCol + 2, 12);
  const colW = useMemo(() => Array.from({ length: cols }, (_, i) => pxWidth(sheet.colWidths[i + 1])), [cols, sheet]);
  const rv = useVirtualizer({ count: rows, getScrollElement: () => parent.current, estimateSize: () => ROW_H, overscan: 12 });
  const cv = useVirtualizer({ horizontal: true, count: cols, getScrollElement: () => parent.current, estimateSize: (i) => colW[i], overscan: 4 });
  const overrides = wb.overrides;
  const sel = selected && selected.startsWith(sheet.name + "!") ? parseA1(selected.slice(sheet.name.length + 1)) : null;
  const projectedCols = useMemo(() => {
    const m = new Map<number, "hist" | "proj">();
    for (let c = 1; c <= sheet.maxCol; c++) {
      const p = periodFor(sheet, Math.min(8, sheet.maxRow), c) ?? periodFor(sheet, 6, c);
      if (p) m.set(c, isHistoricalPeriod(p, sheet.name) ? "hist" : "proj");
    }
    return m;
  }, [sheet]);

  useEffect(() => {
    if (sel) {
      rv.scrollToIndex(sel.row - 1, { align: "auto" });
      cv.scrollToIndex(sel.col - 1, { align: "auto" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const commit = (key: string) => {
    const v = draft.trim();
    setEditing(null);
    if (v === "") return wb.apply(key, null);
    const n = Number(v.replace(/[,$]/g, "").replace(/%$/, ""));
    if (!Number.isFinite(n)) return toast("Enter a numeric value", "neg");
    const isPct = /%$/.test(v);
    wb.apply(key, isPct ? n / 100 : n);
  };

  const move = (dr: number, dc: number) => {
    const p = sel ?? { row: 1, col: 1 };
    const r = Math.min(rows, Math.max(1, p.row + dr));
    const c = Math.min(cols, Math.max(1, p.col + dc));
    onSelect(`${sheet.name}!${toA1(r, c)}`);
  };

  const info = selected ? engine.info(selected) : null;
  const visibleSheets = engine.wb.sheets.filter((s) => showHidden || s.state === "visible");

  const doFind = () => {
    if (!find.trim()) return;
    const n = find.toLowerCase();
    for (const s of engine.wb.sheets) {
      for (const [addr, c] of s.cells) {
        const text = `${typeof c.v === "string" ? c.v : ""} ${c.f ?? ""}`.toLowerCase();
        const key = `${s.name}!${addr}`;
        if (text.includes(n) && key !== selected) {
          onSheet(s.name);
          onSelect(key);
          return;
        }
      }
    }
    toast("No match", "neg");
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* formula bar */}
      <div className="flex items-center gap-2 px-2 h-8 border-b border-border bg-elevated/40">
        <span className="font-mono text-xs w-40 truncate text-muted" title={selected ?? ""}>{selected ?? "—"}</span>
        <span className="text-subtle text-xs italic">fx</span>
        <div className="flex-1 font-mono text-xs truncate" title={info?.formula}>
          {info ? (info.formula ? `=${info.formula}` : info.value === null ? "" : String(isError(info.value) ? info.value.code : info.value)) : ""}
        </div>
        {info && info.isFormula && <span className="chip border-border text-subtle"><Lock size={9} /> formula · read-only</span>}
        {info && !info.isFormula && selected && editableKeys.has(selected) && <span className="chip border-accent/40 text-accent">confirmed input · editable</span>}
        {info?.isStatic && <span className="chip border-neg/40 text-neg">unsupported · cached value</span>}
        <div className="flex items-center gap-1">
          <input className="input h-6 w-36" placeholder="Find label / formula" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === "Enter" && doFind()} aria-label="Find in workbook" />
          <button className="btn-ghost h-6" onClick={doFind} aria-label="Find next">
            <Search size={12} />
          </button>
          <select className="input h-6 w-36" value="" onChange={(e) => {
            const k = engine.nameToKey(e.target.value);
            if (k) {
              onSheet(k.slice(0, k.lastIndexOf("!")));
              onSelect(k);
            }
          }} aria-label="Go to named range">
            <option value="">Named ranges…</option>
            {engine.wb.names.filter((n) => !n.name.startsWith("_xlnm")).map((n) => <option key={n.name} value={n.name}>{n.name}</option>)}
          </select>
        </div>
      </div>

      {/* grid */}
      <div
        ref={parent}
        className="flex-1 min-h-0 overflow-auto relative font-mono text-[11.5px] outline-none bg-bg"
        tabIndex={0}
        onKeyDown={(e) => {
          if (editing) return;
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
            e.preventDefault();
            e.shiftKey ? wb.doRedo() : wb.doUndo();
            return;
          }
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "c" && info) {
            navigator.clipboard?.writeText(info.value === null ? "" : String(isError(info.value) ? info.value.code : info.value));
            return;
          }
          const map: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, 1], Enter: [1, 0] };
          if (map[e.key]) {
            e.preventDefault();
            if (e.key === "Enter" && selected && editableKeys.has(selected)) {
              setEditing(selected);
              setDraft(String(engine.get(selected) ?? ""));
              return;
            }
            move(...map[e.key]);
          } else if (selected && editableKeys.has(selected) && /^[0-9.\-]$/.test(e.key)) {
            setEditing(selected);
            setDraft(e.key);
            e.preventDefault();
          } else if (selected && (e.key === "Delete" || e.key === "Backspace") && editableKeys.has(selected)) wb.apply(selected, null);
        }}
      >
        <div style={{ height: rv.getTotalSize() + ROW_H, width: cv.getTotalSize() + HEAD_W, position: "relative" }}>
          {/* column headers */}
          <div className="sticky top-0 z-20 flex" style={{ height: ROW_H, width: cv.getTotalSize() + HEAD_W }}>
            <div className="sticky left-0 z-30 bg-elevated border-b border-r border-border" style={{ width: HEAD_W, minWidth: HEAD_W }} />
            <div className="relative" style={{ width: cv.getTotalSize() }}>
              {cv.getVirtualItems().map((c) => (
                <div
                  key={c.index}
                  className={cx("absolute top-0 h-full bg-elevated border-b border-r border-border text-center text-2xs text-subtle leading-5", sel?.col === c.index + 1 && "text-fg bg-chart/20", projectedCols.get(c.index + 1) === "proj" && "border-b-chart/60")}
                  style={{ left: c.start, width: c.size }}
                  title={projectedCols.get(c.index + 1) === "proj" ? "Projected period" : projectedCols.get(c.index + 1) === "hist" ? "Historical period" : undefined}
                >
                  {indexToCol(c.index + 1)}
                </div>
              ))}
            </div>
          </div>
          {rv.getVirtualItems().map((r) => {
            const row = r.index + 1;
            return (
              <div key={r.index} className="absolute left-0 flex" style={{ top: r.start + ROW_H, height: ROW_H, width: cv.getTotalSize() + HEAD_W }}>
                <div className={cx("sticky left-0 z-10 bg-elevated border-r border-b border-border text-right pr-1.5 text-2xs text-subtle leading-5", sel?.row === row && "text-fg bg-chart/20")} style={{ width: HEAD_W, minWidth: HEAD_W }}>
                  {row}
                </div>
                <div className="relative" style={{ width: cv.getTotalSize() }}>
                  {cv.getVirtualItems().map((c) => {
                    const col = c.index + 1;
                    const addr = toA1(row, col);
                    const key = `${sheet.name}!${addr}`;
                    const cell = sheet.cells.get(addr);
                    const style = cell?.s !== undefined ? engine.wb.styles[cell.s] : undefined;
                    const value = cell?.f || key in overrides ? engine.get(key) : cell?.v ?? null;
                    const isSel = selected === key;
                    const modified = key in overrides;
                    const isNum = typeof value === "number";
                    const dark = style?.fill ? lum(style.fill) < 0.5 : false;
                    const lightFill = style?.fill && !dark;
                    const color = style?.fontColor?.toUpperCase();
                    const isInputColor = color === "FF0000FF" || (!cell?.f && isNum && editableKeys.has(key));
                    const isLink = color === "FF008000" || (cell?.f && /!/.test(cell.f));
                    const unsupported = cell?.f && engine.isUnresolvedDependency(key);
                    return (
                      <div
                        key={c.index}
                        className={cx(
                          "absolute top-0 h-full px-1 border-r border-b border-border/40 truncate leading-5 cursor-cell",
                          isNum ? "text-right" : "text-left",
                          style?.bold && "font-semibold",
                          dark && "bg-[#1F3864]/70 text-white",
                          lightFill && projectedCols.get(col) !== "proj" && "bg-elevated/70",
                          modified && "bg-accent/20 !text-accent",
                          !modified && isInputColor && "text-input",
                          !modified && !isInputColor && isLink && "text-link",
                          unsupported && "underline decoration-dotted decoration-neg",
                          isError(value) && "text-neg",
                          style?.borderTop && "border-t border-t-subtle",
                          isSel && "outline outline-2 -outline-offset-2 outline-chart z-10",
                        )}
                        style={{ left: c.start, width: c.size, paddingLeft: style?.indent ? 4 + style.indent * 10 : undefined }}
                        onMouseDown={() => onSelect(key)}
                        onDoubleClick={() => {
                          if (editableKeys.has(key)) {
                            setEditing(key);
                            setDraft(String(engine.get(key) ?? ""));
                          } else if (cell?.f) toast("Formula cells are read-only. Confirm input cells in the Assumptions tab to edit them.");
                          else if (isNum) toast("Confirm this cell as a mapped assumption before editing (protects historical actuals).");
                        }}
                        title={cell?.f ? `=${cell.f}` : undefined}
                      >
                        {editing === key ? (
                          <input
                            autoFocus
                            className="w-full h-full bg-bg text-fg outline-none text-right"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onBlur={() => commit(key)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commit(key);
                              if (e.key === "Escape") setEditing(null);
                              e.stopPropagation();
                            }}
                          />
                        ) : (
                          formatValue(value, style?.numFmt)
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* sheet tabs */}
      <div className="flex items-center gap-0.5 h-7 border-t border-border bg-nav overflow-x-auto px-1">
        {visibleSheets.map((s) => (
          <button key={s.name} onClick={() => onSheet(s.name)} className={cx("h-6 px-2.5 text-xs whitespace-nowrap rounded-sm", s.name === sheet.name ? "bg-panel text-fg border border-border" : "text-muted hover:text-fg", s.state !== "visible" && "italic")}>
            {s.name}
            {s.state !== "visible" && " (hidden)"}
          </button>
        ))}
        {engine.wb.sheets.some((s) => s.state !== "visible") && (
          <label className="ml-2 text-2xs text-subtle flex items-center gap-1">
            <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> hidden sheets
          </label>
        )}
        <div className="ml-auto flex items-center gap-3 text-2xs text-subtle pr-2 shrink-0">
          <span><span className="text-input">■</span> input</span>
          <span>■ formula</span>
          <span><span className="text-link">■</span> cross-sheet</span>
          <span><span className="text-accent">■</span> analyst-modified</span>
          <span className="underline decoration-dotted decoration-neg">unsupported</span>
        </div>
      </div>
    </div>
  );
}
