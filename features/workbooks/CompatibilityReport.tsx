"use client";
import type { CompatibilityReport as Report } from "@/lib/workbook-engine/model";
import { Badge, cx } from "@/components/ui";

export function CompatibilityReport({ report, compact }: { report: Report; compact?: boolean }) {
  const st = report.stats;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        {report.supported ? <Badge tone="pos">Supported for recalculation</Badge> : <Badge tone="neg">Blocking issue</Badge>}
        <span className="text-xs text-muted">
          {st.sheets} sheets{st.hiddenSheets ? ` (${st.hiddenSheets} hidden)` : ""} · {st.formulaCells.toLocaleString()} formulas · {st.crossSheetFormulas.toLocaleString()} cross-sheet · {st.namedRanges} named ranges
          {st.sharedFormulaCells ? ` · ${st.sharedFormulaCells} shared-formula cells expanded` : ""}
        </span>
      </div>
      {report.issues.length ? (
        <ul className="space-y-1">
          {report.issues.map((i) => (
            <li key={i.code + i.message} className={cx("text-xs border-l-2 pl-2", i.severity === "blocking" ? "border-neg" : i.severity === "warning" ? "border-warn" : "border-border")}>
              <span className={cx("uppercase text-2xs mr-1", i.severity === "blocking" ? "text-neg" : i.severity === "warning" ? "text-warn" : "text-subtle")}>{i.severity}</span>
              {i.message}
              {i.cells && !compact && <span className="text-subtle font-mono"> {i.cells.slice(0, 5).join(", ")}{i.cells.length > 5 ? "…" : ""}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-xs text-muted">No macros, external links, add-in functions, unsupported functions or iterative calculation detected.</div>
      )}
      {!compact && (
        <div className="text-2xs text-subtle">
          Functions used: {st.functionsUsed.join(", ") || "none"}. Calculation: {report.calc.iterate ? "iterative" : "standard"}{report.calc.calcMode ? `, ${report.calc.calcMode}` : ""}. Macros are never executed.
        </div>
      )}
    </div>
  );
}
