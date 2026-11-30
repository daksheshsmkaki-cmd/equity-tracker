"use client";
import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import type { Workbench } from "./useWorkbench";
import { fmtCell } from "./common";
import { describeCell } from "@/lib/workbook-engine/analysis";
import { useAnalystContext } from "@/lib/store/context";
import { Badge, Callout, cx, Panel, Seg } from "@/components/ui";

export function DependencyTab({ wb, selected, onSelect }: { wb: Workbench; selected: string | null; onSelect: (k: string) => void }) {
  const s = wb.session!;
  const askClaude = useAnalystContext((x) => x.askClaude);
  const cell = selected ?? wb.assumptions[0]?.key ?? null;
  const [target, setTarget] = useState(s.headline[0]?.key ?? "");
  const [dir, setDir] = useState<"dependents" | "precedents">("dependents");
  if (!cell) return <Callout>Select a cell in the Viewer or Assumptions tab.</Callout>;
  const chain = target ? s.engine.chain(cell, target) : null;
  const d = describeCell(s.engine, cell);
  const reach = s.engine.downstream(cell);
  const reachedOutputs = s.headline.filter((h) => reach.has(h.key));
  return (
    <div className="grid xl:grid-cols-2 gap-3">
      <Panel
        title={<span>Formula chain · <span className="font-mono text-xs">{cell}</span></span>}
        actions={
          <button className="btn-ghost" onClick={() => askClaude(`Explain in plain language how ${cell} (${d.label}${d.period ? `, ${d.period}` : ""}) flows through the model to ${target}. Use get_model_dependencies with chain_to_price and cite the cells.`)}>
            <Sparkles size={12} /> Explain with Claude
          </button>
        }
      >
        <div className="p-3 space-y-2">
          <div className="flex items-center gap-2 text-sm">
            <span className="label">Target output</span>
            <select className="input h-6" value={target} onChange={(e) => setTarget(e.target.value)}>
              {s.headline.map((h) => <option key={h.key} value={h.key}>{h.label}</option>)}
            </select>
          </div>
          {chain ? (
            <ol className="space-y-1">
              {chain.map((k, i) => {
                const info = s.engine.info(k);
                const dd = describeCell(s.engine, k);
                return (
                  <li key={k} className="flex items-start gap-2">
                    <span className="text-2xs text-subtle w-4 text-right mt-1">{i + 1}</span>
                    <div className="flex-1 min-w-0 border border-border rounded px-2 py-1 hover:border-subtle cursor-pointer" onClick={() => onSelect(k)}>
                      <div className="flex items-center gap-2">
                        <span className="text-sm truncate">{dd.label}</span>
                        {dd.period && <span className="text-2xs text-subtle">{dd.period}</span>}
                        <span className="font-mono text-2xs text-chart ml-auto">{k}</span>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-2xs text-muted">
                        <span className="truncate">{info.formula ? `=${info.formula}` : "input"}</span>
                        <span className="ml-auto text-fg">{fmtCell(s.engine, k, info.value)}</span>
                      </div>
                    </div>
                    {i < chain.length - 1 && <ArrowRight size={12} className="text-subtle mt-2 hidden" />}
                  </li>
                );
              })}
            </ol>
          ) : (
            <Callout tone="warn">{cell} does not feed {target}. It reaches {reachedOutputs.length ? reachedOutputs.map((o) => o.label).join(", ") : "no headline outputs"}.</Callout>
          )}
          <div className="text-2xs text-subtle">
            Shortest path through the formula dependency graph. {reach.size} downstream formula cells depend on this cell.
            {[...reach].some((k) => s.engine.isUnresolvedDependency(k)) && <span className="text-warn"> Some downstream cells use unsupported functions; resolution is incomplete there.</span>}
          </div>
        </div>
      </Panel>
      <Panel title="Dependency explorer" actions={<Seg size="xs" value={dir} onChange={setDir} options={[{ id: "dependents", label: "Dependents" }, { id: "precedents", label: "Precedents" }]} />}>
        <div className="p-2 max-h-[560px] overflow-auto">
          <TreeNode wb={wb} k={cell} dir={dir} depth={0} onSelect={onSelect} seen={new Set()} />
        </div>
      </Panel>
    </div>
  );
}

function TreeNode({ wb, k, dir, depth, onSelect, seen }: { wb: Workbench; k: string; dir: "dependents" | "precedents"; depth: number; onSelect: (k: string) => void; seen: Set<string> }) {
  const s = wb.session!;
  const [open, setOpen] = useState(depth < 1);
  const children = [...((dir === "dependents" ? s.engine.dependents : s.engine.precedents).get(k) ?? [])];
  const d = describeCell(s.engine, k);
  const info = s.engine.info(k);
  const loop = seen.has(k);
  return (
    <div style={{ paddingLeft: depth ? 12 : 0 }}>
      <div className={cx("flex items-center gap-1.5 h-6 text-xs rounded px-1 hover:bg-elevated")}>
        <button className="w-3" onClick={() => setOpen((o) => !o)} disabled={!children.length || loop} aria-label="Expand">
          {children.length && !loop ? open ? <ChevronDown size={11} /> : <ChevronRight size={11} /> : null}
        </button>
        <button className="font-mono text-chart" onClick={() => onSelect(k)}>{k}</button>
        <span className="truncate text-muted">{d.label}{d.period ? ` · ${d.period}` : ""}</span>
        {info.isStatic && <Badge tone="neg">unsupported</Badge>}
        <span className="ml-auto font-mono">{fmtCell(s.engine, k, info.value)}</span>
        {children.length > 0 && <span className="text-2xs text-subtle">{children.length}</span>}
      </div>
      {open && !loop && children.slice(0, 60).map((c) => <TreeNode key={c} wb={wb} k={c} dir={dir} depth={depth + 1} onSelect={onSelect} seen={new Set([...seen, k])} />)}
      {open && children.length > 60 && <div className="text-2xs text-subtle pl-6">… {children.length - 60} more</div>}
    </div>
  );
}
