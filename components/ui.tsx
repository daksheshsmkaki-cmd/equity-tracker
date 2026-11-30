"use client";
import clsx from "clsx";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, Download, Info, X } from "lucide-react";
import { copyText, toCsv, toTsv, download } from "@/lib/format";

export const cx = clsx;

export function Panel({ title, actions, children, className, bodyClass, id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; id?: string }) {
  return (
    <section className={cx("panel flex flex-col min-w-0", className)} id={id}>
      {title !== undefined && (
        <header className="panel-head">
          <div className="flex items-center gap-2 min-w-0 truncate">{title}</div>
          {actions && <div className="flex items-center gap-1 shrink-0">{actions}</div>}
        </header>
      )}
      <div className={cx("min-h-0 flex-1", bodyClass)}>{children}</div>
    </section>
  );
}

export function Badge({ children, tone = "neutral", title }: { children: ReactNode; tone?: "neutral" | "pos" | "neg" | "warn" | "accent" | "chart" | "muted"; title?: string }) {
  const tones: Record<string, string> = {
    neutral: "border-border text-muted bg-elevated",
    pos: "border-pos/40 text-pos bg-pos/10",
    neg: "border-neg/40 text-neg bg-neg/10",
    warn: "border-warn/40 text-warn bg-warn/10",
    accent: "border-accent/40 text-accent bg-accent/10",
    chart: "border-chart/40 text-chart bg-chart/10",
    muted: "border-border text-subtle",
  };
  return (
    <span className={cx("chip", tones[tone])} title={title}>
      {children}
    </span>
  );
}

export function BasisBadge({ basis }: { basis: string }) {
  const map: Record<string, [string, "warn" | "chart" | "accent" | "neutral" | "pos" | "muted"]> = {
    synthetic: ["SYNTHETIC", "warn"],
    sec: ["SEC EDGAR", "chart"],
    reported: ["Reported", "chart"],
    derived: ["Derived", "neutral"],
    company_adjusted: ["Company-adjusted", "accent"],
    manual: ["Analyst-entered", "accent"],
    illustrative: ["Illustrative", "warn"],
    calculated: ["Calculated", "neutral"],
    ai: ["AI interpretation", "accent"],
    recorded: ["Recorded demo", "warn"],
  };
  const [label, tone] = map[basis] ?? [basis, "neutral"];
  return <Badge tone={tone}>{label}</Badge>;
}

export function Tabs<T extends string>({ tabs, value, onChange, right }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void; right?: ReactNode }) {
  return (
    <div className="flex items-end border-b border-border gap-0.5 overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.id} className={cx("tab", value === t.id && "tab-active")} onClick={() => onChange(t.id)} role="tab" aria-selected={value === t.id}>
          {t.label}
        </button>
      ))}
      <div className="ml-auto flex items-center gap-1 pb-0.5">{right}</div>
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange, size = "sm" }: { options: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; size?: "sm" | "xs" }) {
  return (
    <div className="inline-flex rounded border border-border overflow-hidden">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={cx("px-2 border-r last:border-r-0 border-border", size === "xs" ? "h-6 text-2xs" : "h-7 text-sm", value === o.id ? "bg-elevated text-fg" : "text-muted hover:text-fg")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Metric({ label, value, sub, tone, mono = true }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: string; mono?: boolean }) {
  return (
    <div className="px-3 py-2 min-w-0">
      <div className="label truncate">{label}</div>
      <div className={cx("text-xl mt-0.5 truncate", mono && "font-mono num", tone)}>{value}</div>
      {sub && <div className="text-xs text-subtle truncate">{sub}</div>}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-10 px-6 gap-2">
      <div className="text-md text-fg">{title}</div>
      {children && <div className="text-sm text-muted max-w-md">{children}</div>}
      {action}
    </div>
  );
}

export function Callout({ tone = "neutral", children, title }: { tone?: "neutral" | "warn" | "neg" | "pos"; children: ReactNode; title?: string }) {
  const t = { neutral: "border-border bg-elevated", warn: "border-warn/40 bg-warn/5", neg: "border-neg/40 bg-neg/5", pos: "border-pos/40 bg-pos/5" }[tone];
  return (
    <div className={cx("border rounded px-3 py-2 text-sm flex gap-2", t)}>
      <Info size={14} className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0">
        {title && <div className="font-medium text-fg">{title}</div>}
        <div className="text-muted">{children}</div>
      </div>
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted p-3" role="status">
      <span className="inline-block w-3 h-3 border-2 border-subtle border-t-chart rounded-full animate-spin" />
      {label}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="text-2xs text-subtle">{hint}</span>}
    </label>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-[10vh] px-4" onMouseDown={onClose}>
      <div className={cx("panel w-full shadow-2xl max-h-[80vh] flex flex-col", wide ? "max-w-4xl" : "max-w-lg")} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <header className="panel-head">
          <span>{title}</span>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </header>
        <div className="p-3 overflow-auto">{children}</div>
      </div>
    </div>
  );
}

// ---------- toast ----------
interface Toast {
  id: number;
  text: string;
  tone: "pos" | "neg" | "neutral";
}
export const useToasts = create<{ toasts: Toast[]; push: (text: string, tone?: Toast["tone"]) => void; drop: (id: number) => void }>((set) => ({
  toasts: [],
  push: (text, tone = "neutral") => {
    const id = Date.now() + Math.random();
    set((s) => ({ toasts: [...s.toasts, { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 3500);
  },
  drop: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
export const toast = (text: string, tone?: Toast["tone"]) => useToasts.getState().push(text, tone);

export function Toaster() {
  const { toasts, drop } = useToasts();
  return (
    <div className="fixed bottom-8 right-3 z-[60] flex flex-col gap-1.5" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} onClick={() => drop(t.id)} className={cx("panel px-3 py-2 text-sm text-left shadow-lg flex items-center gap-2", t.tone === "pos" && "border-pos/50", t.tone === "neg" && "border-neg/50")}>
          {t.tone === "pos" ? <Check size={13} className="text-pos" /> : t.tone === "neg" ? <X size={13} className="text-neg" /> : <Info size={13} className="text-muted" />}
          {t.text}
        </button>
      ))}
    </div>
  );
}

// ---------- DataTable ----------
export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  value?: (row: T) => string | number | null | undefined; // for sort/filter/export
  align?: "left" | "right";
  width?: number;
  hidden?: boolean;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchable = true,
  exportName,
  onRowClick,
  selectedKey,
  dense,
  maxHeight,
  toolbar,
  emptyText = "No rows",
  exportSource,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  searchable?: boolean;
  exportName?: string;
  onRowClick?: (r: T) => void;
  selectedKey?: string | null;
  dense?: boolean;
  maxHeight?: number | string;
  toolbar?: ReactNode;
  emptyText?: string;
  exportSource?: string;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(columns.filter((c) => c.hidden).map((c) => c.id)));
  const [colMenu, setColMenu] = useState(false);
  const visibleCols = columns.filter((c) => !hidden.has(c.id));
  const filtered = useMemo(() => {
    let r = rows;
    if (q.trim()) {
      const needle = q.toLowerCase();
      r = r.filter((row) => columns.some((c) => String(c.value?.(row) ?? "").toLowerCase().includes(needle)));
    }
    if (sort) {
      const col = columns.find((c) => c.id === sort.id);
      if (col?.value)
        r = [...r].sort((a, b) => {
          const x = col.value!(a);
          const y = col.value!(b);
          if (x === y) return 0;
          if (x === null || x === undefined) return 1;
          if (y === null || y === undefined) return -1;
          return (x < y ? -1 : 1) * sort.dir;
        });
    }
    return r;
  }, [rows, q, sort, columns]);
  const exportRows = () => filtered.map((r) => visibleCols.map((c) => c.value?.(r) ?? null));
  const doCopy = async () => {
    const ok = await copyText(toTsv(visibleCols.map((c) => c.header), exportRows()));
    toast(ok ? `Copied ${filtered.length} rows (tab-separated)` : "Clipboard unavailable", ok ? "pos" : "neg");
  };
  const doCsv = () => download(`${exportName ?? "table"}.csv`, toCsv(visibleCols.map((c) => c.header), exportRows()), "text/csv");
  const doXlsx = async () => {
    const { downloadWorkbook } = await import("@/lib/export/xlsx");
    await downloadWorkbook(exportName ?? "table", [
      {
        name: exportName ?? "Table",
        title: exportName ?? "Equity Tracker table",
        columns: visibleCols.map((c) => ({ header: c.header, format: c.align === "right" ? "num" : "text" })),
        rows: exportRows(),
        source: exportSource ?? "Equity Tracker",
      },
    ]);
  };
  return (
    <div className="flex flex-col min-h-0">
      <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-border">
        {searchable && <input className="input w-48" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter rows" />}
        {toolbar}
        <div className="ml-auto flex items-center gap-1 relative">
          <span className="text-2xs text-subtle mr-1">{filtered.length} rows</span>
          <button className="btn-ghost" onClick={() => setColMenu((v) => !v)} title="Columns">
            Columns <ChevronDown size={12} />
          </button>
          {colMenu && (
            <div className="absolute right-0 top-8 z-30 panel p-2 w-52 shadow-xl" onMouseLeave={() => setColMenu(false)}>
              {columns.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm py-0.5">
                  <input
                    type="checkbox"
                    checked={!hidden.has(c.id)}
                    onChange={() =>
                      setHidden((h) => {
                        const n = new Set(h);
                        n.has(c.id) ? n.delete(c.id) : n.add(c.id);
                        return n;
                      })
                    }
                  />
                  {c.header}
                </label>
              ))}
            </div>
          )}
          <button className="btn-ghost" onClick={doCopy} title="Copy as TSV for Excel">
            <Copy size={12} />
          </button>
          <button className="btn-ghost" onClick={doCsv} title="Download CSV">
            CSV
          </button>
          <button className="btn-ghost" onClick={doXlsx} title="Download XLSX">
            <Download size={12} /> XLSX
          </button>
        </div>
      </div>
      <div className="overflow-auto min-h-0" style={{ maxHeight }}>
        <table className="tbl">
          <thead>
            <tr>
              {visibleCols.map((c) => (
                <th
                  key={c.id}
                  style={{ width: c.width }}
                  className={cx(c.align === "right" && "text-right", c.value && "cursor-pointer select-none")}
                  onClick={() => c.value && setSort((s) => (s?.id === c.id ? (s.dir === 1 ? { id: c.id, dir: -1 } : null) : { id: c.id, dir: 1 }))}
                >
                  <span className="inline-flex items-center gap-1">
                    {c.header}
                    {sort?.id === c.id && (sort.dir === 1 ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const k = rowKey(r);
              return (
                <tr key={k} onClick={() => onRowClick?.(r)} className={cx(onRowClick && "cursor-pointer", selectedKey === k && "[&>td]:bg-chart/10")}>
                  {visibleCols.map((c) => (
                    <td key={c.id} className={cx(c.align === "right" && "td-num", dense && "h-6")}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              );
            })}
            {!filtered.length && (
              <tr>
                <td colSpan={visibleCols.length} className="text-center text-subtle py-6">
                  {emptyText}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function useClickOutside<T extends HTMLElement>(cb: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && cb();
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [cb]);
  return ref;
}

export function StatusDot({ tone }: { tone: "pos" | "neg" | "warn" | "muted" | "chart" }) {
  const c = { pos: "bg-pos", neg: "bg-neg", warn: "bg-warn", muted: "bg-subtle", chart: "bg-chart" }[tone];
  return <span className={cx("inline-block w-1.5 h-1.5 rounded-full", c)} />;
}

export const severityTone = (s: string): "neg" | "warn" | "chart" | "muted" => (s === "high" ? "neg" : s === "medium" ? "warn" : s === "low" ? "chart" : "muted");
