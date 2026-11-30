"use client";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Copy, Play, Sparkles, Trash2 } from "lucide-react";
import type { Workbench } from "./useWorkbench";
import { fmtCell } from "./common";
import { simulate } from "@/lib/workbook-engine/session";
import { sequentialBridge } from "@/lib/financial-engine";
import { describeCell } from "@/lib/workbook-engine/analysis";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { Badge, Callout, cx, Panel, toast } from "@/components/ui";
import type { ScenarioRecord } from "@/lib/store/types";
import { fmtPct, signClass, uid } from "@/lib/format";

/** Built-in cases: use the workbook's own scenario selector when one exists, otherwise standard shocks to confirmed drivers. */
function builtInCases(wb: Workbench): { kind: ScenarioRecord["kind"]; name: string; edits: Record<string, number>; description: string }[] {
  const s = wb.session!;
  const selector = s.assumptions.find((a) => a.category === "scenario_selector");
  const out: { kind: ScenarioRecord["kind"]; name: string; edits: Record<string, number>; description: string }[] = [{ kind: "original", name: "Original model", edits: {}, description: "Uploaded workbook, no edits" }];
  if (selector) {
    out.push(
      { kind: "bear", name: "Bear case", edits: { [selector.key]: 1 }, description: `Workbook selector ${selector.key} = 1` },
      { kind: "base", name: "Base case", edits: { [selector.key]: 2 }, description: `Workbook selector ${selector.key} = 2` },
      { kind: "bull", name: "Bull case", edits: { [selector.key]: 3 }, description: `Workbook selector ${selector.key} = 3` },
    );
    return out;
  }
  const growth = wb.assumptions.filter((a) => /growth/.test(a.category) && a.valueType === "percent");
  const margin = wb.assumptions.filter((a) => a.category === "margin" && a.valueType === "percent");
  const shock = (g: number, m: number) => Object.fromEntries([...growth.map((a) => [a.key, a.original + g]), ...margin.map((a) => [a.key, a.original + m])]);
  if (growth.length || margin.length)
    out.push(
      { kind: "bear", name: "Bear case", edits: shock(-0.02, -0.015), description: "Growth −200 bps, margins −150 bps on confirmed drivers" },
      { kind: "base", name: "Base case", edits: {}, description: "As modelled" },
      { kind: "bull", name: "Bull case", edits: shock(0.015, 0.01), description: "Growth +150 bps, margins +100 bps on confirmed drivers" },
    );
  return out;
}

export function ScenariosTab({ wb }: { wb: Workbench }) {
  const s = wb.session!;
  const ws = useWorkspace();
  const askClaude = useAnalystContext((x) => x.askClaude);
  const saved = ws.scenarios.filter((x) => x.workbookId === s.id);
  const builtIns = useMemo(() => builtInCases(wb), [wb]);
  const outKeys = s.headline.map((h) => h.key);
  const extraKeys = s.series.filter((x) => ["revenue", "ebitda", "eps", "fcf", "net_debt"].includes(x.category)).map((x) => x.points.filter((p) => p.projected).slice(-1)[0]?.key).filter(Boolean) as string[];
  const keys = [...outKeys, ...extraKeys];
  const all = useMemo(() => {
    const list = [
      ...builtIns.map((b) => ({ id: `builtin-${b.kind}`, name: b.name, kind: b.kind, edits: b.edits, description: b.description, saved: false as const })),
      ...saved.map((x) => ({ id: x.id, name: x.name, kind: x.kind, edits: x.edits, description: x.reasoning, saved: true as const, rec: x })),
    ];
    return list.map((sc) => ({ ...sc, outputs: simulate(s.engine, sc.edits, keys, { fromOriginal: true }) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [builtIns, saved, s]);
  const [selId, setSelId] = useState<string>(all.find((x) => x.kind === "bear")?.id ?? all[0].id);
  const selected = all.find((x) => x.id === selId) ?? all[0];
  const priceKey = outKeys[0];

  const bridge = useMemo(() => {
    if (!priceKey) return null;
    const changes = Object.entries(selected.edits).map(([k, v]) => ({ id: k, label: describeCell(s.engine, k).label + (describeCell(s.engine, k).period ? ` ${describeCell(s.engine, k).period}` : ""), from: s.engine.info(k).cached as number, to: v }));
    // group by label (e.g. the same driver across forecast years) to keep the bridge readable
    const groups = new Map<string, typeof changes>();
    for (const c of changes) {
      const g = describeCell(s.engine, c.id).label;
      groups.set(g, [...(groups.get(g) ?? []), c]);
    }
    const grouped = [...groups.entries()].map(([label, cs]) => ({ id: label, label, from: 0, to: 0, cells: cs }));
    const res = sequentialBridge(grouped, (applied) => {
      const edits: Record<string, number> = {};
      for (const g of grouped) if (g.id in applied) for (const c of g.cells) edits[c.id] = c.to;
      const v = simulate(s.engine, edits, [priceKey], { fromOriginal: true })[priceKey];
      return typeof v === "number" ? v : null;
    });
    return res;
  }, [selected, priceKey, s]);

  const loadIntoModel = (edits: Record<string, number>) => {
    wb.setMany(edits, true);
    toast("Scenario loaded into the workbook view (original file unchanged)", "pos");
  };

  return (
    <div className="space-y-3">
      <Panel
        title="Scenario comparison"
        actions={
          <>
            <button className="btn-ghost" onClick={() => askClaude("Suggest a bear case and a bull case for this model with specific cell edits and reasoning, and simulate their effect on the price target. Propose them for my approval.")}>
              <Sparkles size={12} /> Claude scenario suggestions
            </button>
          </>
        }
      >
        <div className="overflow-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th>Scenario</th>
                <th>Inputs changed</th>
                {keys.map((k) => (
                  <th key={k} className="text-right" title={k}>
                    {describeCell(s.engine, k).label}
                    {describeCell(s.engine, k).period ? ` ${describeCell(s.engine, k).period}` : ""}
                  </th>
                ))}
                <th className="text-right">Δ price vs original</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {all.map((sc) => {
                const p0 = all[0].outputs[priceKey];
                const p = sc.outputs[priceKey];
                const d = typeof p0 === "number" && typeof p === "number" ? p / p0 - 1 : null;
                return (
                  <tr key={sc.id} className={cx("cursor-pointer", sc.id === selected.id && "[&>td]:bg-chart/10")} onClick={() => setSelId(sc.id)}>
                    <td>
                      <div className="flex items-center gap-1.5">
                        {sc.name}
                        {sc.saved ? <Badge tone={sc.rec!.status === "approved" ? "pos" : "neutral"}>{sc.rec!.status}</Badge> : <Badge tone="muted">built-in</Badge>}
                        {sc.saved && sc.rec!.claudeSuggestion && <Badge tone="accent">{/demo/i.test(sc.rec!.claudeSuggestion) ? "Demo-suggested" : "Claude-suggested"}</Badge>}
                      </div>
                    </td>
                    <td className="text-muted text-xs">{Object.keys(sc.edits).length || "none"}</td>
                    {keys.map((k) => (
                      <td key={k} className="td-num">{fmtCell(s.engine, k, sc.outputs[k])}</td>
                    ))}
                    <td className={cx("td-num", signClass(d))}>{d === null ? "—" : fmtPct(d)}</td>
                    <td onClick={(e) => e.stopPropagation()} className="whitespace-nowrap">
                      <button className="btn-ghost h-6" title="Load into workbook view" onClick={() => loadIntoModel(sc.edits)}>
                        <Play size={11} />
                      </button>
                      <button
                        className="btn-ghost h-6"
                        title="Copy scenario"
                        onClick={() => {
                          ws.saveScenario({ id: uid("sc"), workbookId: s.id, name: `${sc.name} (copy)`, kind: "custom", edits: { ...sc.edits }, outputs: Object.fromEntries(outKeys.map((k) => [k, typeof sc.outputs[k] === "number" ? (sc.outputs[k] as number) : null])), calculatedAt: new Date().toISOString(), reasoning: `Copied from ${sc.name}`, status: "draft", exports: [], parentId: sc.id });
                          toast("Scenario copied — load it, adjust inputs, then save", "pos");
                        }}
                      >
                        <Copy size={11} />
                      </button>
                      {sc.saved && (
                        <button className="btn-ghost h-6" title="Delete saved scenario" onClick={() => ws.removeScenario(sc.id)}>
                          <Trash2 size={11} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Every value is the workbook recalculated with that scenario&apos;s input edits. {builtIns[1]?.description}.</div>
      </Panel>

      <div className="grid lg:grid-cols-2 gap-3">
        <Panel title={`Implied price by scenario`}>
          <div className="h-56 p-2">
            <ResponsiveContainer>
              <BarChart data={all.map((sc) => ({ name: sc.name, value: typeof sc.outputs[priceKey] === "number" ? sc.outputs[priceKey] : null }))} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="rgb(var(--border))" strokeDasharray="2 4" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" interval={0} />
                <YAxis tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" width={48} />
                <Tooltip contentStyle={{ background: "rgb(var(--elevated))", border: "1px solid rgb(var(--border))", fontSize: 11 }} formatter={(v: any) => (typeof v === "number" ? v.toFixed(2) : v)} />
                <Bar dataKey="value" isAnimationActive={false}>
                  {all.map((sc) => (
                    <Cell key={sc.id} fill={sc.id === selected.id ? "rgb(var(--accent))" : "rgb(var(--chart))"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel title={`Valuation bridge: original → ${selected.name}`}>
          {bridge && bridge.steps.length ? (
            <div className="p-2 space-y-2">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Step (applied in order)</th>
                    <th className="text-right">Cells</th>
                    <th className="text-right">Price after</th>
                    <th className="text-right">Δ</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="text-muted">Original model</td>
                    <td></td>
                    <td className="td-num">{fmtCell(s.engine, priceKey, bridge.start)}</td>
                    <td></td>
                  </tr>
                  {bridge.steps.map((st) => (
                    <tr key={st.id}>
                      <td className="max-w-[220px] truncate">{st.label}</td>
                      <td className="td-num">{(st as any).cells?.length ?? 1}</td>
                      <td className="td-num">{fmtCell(s.engine, priceKey, st.outputAfter)}</td>
                      <td className={cx("td-num", signClass(st.delta))}>{st.delta === null ? "—" : (st.delta >= 0 ? "+" : "") + st.delta.toFixed(2)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td>{selected.name}</td>
                    <td></td>
                    <td className="td-num">{fmtCell(s.engine, priceKey, bridge.end)}</td>
                    <td className="td-num">{bridge.start !== null && bridge.end !== null ? (bridge.end - bridge.start >= 0 ? "+" : "") + (bridge.end - bridge.start).toFixed(2) : "—"}</td>
                  </tr>
                </tbody>
              </table>
              <Callout>Sequential attribution: each driver group is applied cumulatively in the order listed and its Δ is measured after the previous steps. When drivers interact, a different order gives different step values (the total is unchanged; residual {bridge.residual?.toFixed(6) ?? "—"}).</Callout>
            </div>
          ) : (
            <div className="p-4 text-sm text-muted">Select a scenario with input edits to see the bridge.</div>
          )}
        </Panel>
      </div>
    </div>
  );
}
