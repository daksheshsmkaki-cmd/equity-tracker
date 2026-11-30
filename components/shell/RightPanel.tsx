"use client";
import { useAnalystContext } from "@/lib/store/context";
import { ClaudePanel } from "@/features/claude/ClaudePanel";
import { cx } from "@/components/ui";
import { X } from "lucide-react";

export function RightPanel() {
  const { rightOpen, rightTab, setRight, inspector } = useAnalystContext();
  return (
    <aside className={cx("shrink-0 border-l border-border bg-panel flex-col w-[360px] xl:w-[400px] min-h-0", rightOpen ? "hidden lg:flex" : "hidden")} aria-label="Contextual panel">
      <div className="flex items-center border-b border-border h-8">
        <button className={cx("tab h-8", rightTab === "claude" && "tab-active")} onClick={() => setRight(true, "claude")}>
          Claude Analyst
        </button>
        <button className={cx("tab h-8", rightTab === "inspector" && "tab-active")} onClick={() => setRight(true, "inspector")}>
          Inspector{inspector ? ` · ${inspector.title}` : ""}
        </button>
        <button className="btn-ghost ml-auto mr-1" onClick={() => setRight(false)} aria-label="Close panel">
          <X size={13} />
        </button>
      </div>
      <div className="flex-1 min-h-0">
        <div className={cx("h-full", rightTab !== "claude" && "hidden")}>
          <ClaudePanel />
        </div>
        {rightTab === "inspector" && (
          <div className="h-full overflow-auto p-3 text-sm">{inspector ? inspector.body : <div className="text-muted">Select a cell, financial value, source or alert to inspect its details and provenance here.</div>}</div>
        )}
      </div>
    </aside>
  );
}
