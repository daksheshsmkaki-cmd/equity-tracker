"use client";
import { useMemo, useState } from "react";
import { Check, RotateCcw, Save, Sparkles } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid, Legend } from "recharts";
import type { Workbench } from "./useWorkbench";
import { delta, fmtAssumption, fmtCell, useBaseline } from "./common";
import { Badge, Callout, cx, Panel, Seg, toast } from "@/components/ui";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import type { MappedAssumption } from "@/lib/store/types";
import { fmtPct, signClass, uid } from "@/lib/format";

export function OutputsStrip({ wb }: { wb: Workbench }) {
  const s = wb.session!;
  const base = useBaseline(wb);
  return (
    <div className="panel grid grid-cols-2 md:grid-cols-5 divide-x divide-border">
      {s.headline.slice(0, 5).map((h) => {
        const v = s.engine.get(h.key);
        const d = delta(base[h.key], v);
        return (
          <div key={h.key} className="px-3 py-2 min-w-0">
            <div className="label truncate" title={h.key}>{h.label}</div>
            <div className="font-mono num text-xl">{fmtCell(s.engine, h.key, v)}</div>
            <div className="text-2xs text-subtle font-mono truncate">
              orig {fmtCell(s.engine, h.key, base[h.key])}
              {d !== null && Math.abs(d) > 1e-9 && <span className={cx("ml-1", signClass(d))}>({d > 0 ? "+" : ""}{fmtPct(d)})</span>}
            </div>
          </div>
        );
      })}
      {!s.headline.length && <div className="px-3 py-2 text-sm text-muted col-span-5">No headline valuation outputs detected. Map outputs in the Assumptions tab.</div>}
    </div>
  );
}

export function SeriesChart({ wb, categories = ["revenue", "ebitda", "fcf", "eps"] }: { wb: Workbench; categories?: string[] }) {
  const s = wb.session!;
  const base = useBaseline(wb);
  const series = s.series.filter((x) => categories.includes(x.category));
  const [pick, setPick] = useState(series[0]?.id ?? "");
  const sel = series.find((x) => x.id === pick) ?? series[0];
  if (!sel) return null;
  const data = sel.points.map((p) => ({ period: p.period, original: num(base[p.key]), scenario: num(s.engine.get(p.key)), projected: p.projected }));
  return (
    <Panel
      title={<span>Scenario vs original · <span className="text-muted">{sel.label}</span></span>}
      actions={<select className="input h-6" value={sel.id} onChange={(e) => setPick(e.target.value)} aria-label="Series">{series.map((x) => <option key={x.id} value={x.id}>{x.label} ({x.sheet})</option>)}</select>}
    >
      <div className="h-52 p-2">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
            <CartesianGrid stroke="rgb(var(--border))" strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="period" tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" />
            <YAxis tick={{ fill: "rgb(var(--muted))", fontSize: 10 }} stroke="rgb(var(--border))" width={56} tickFormatter={(v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.abs(v) < 1 ? `${(v * 100).toFixed(0)}%` : v.toFixed(1))} />
            <Tooltip contentStyle={{ background: "rgb(var(--elevated))", border: "1px solid rgb(var(--border))", fontSize: 11 }} formatter={(v: any) => (typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : v)} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Line type="monotone" dataKey="original" stroke="rgb(var(--subtle))" strokeDasharray="4 3" dot={false} name="Original model" isAnimationActive={false} />
            <Line type="monotone" dataKey="scenario" stroke="rgb(var(--accent))" dot={{ r: 2 }} name="Current scenario" isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="px-3 pb-2 text-2xs text-subtle">Values are recalculated workbook formulas ({sel.sheet} row {sel.row}). Projected periods: {sel.points.filter((p) => p.projected).map((p) => p.period).join(", ")}.</div>
    </Panel>
  );
}

const num = (v: unknown) => (typeof v === "number" ? v : null);

export function AssumptionsTab({ wb, onSelectCell }: { wb: Workbench; onSelectCell: (k: string) => void }) {
  const s = wb.session!;
  const ws = useWorkspace();
  const askClaude = useAnalystContext((x) => x.askClaude);
  const [mode, setMode] = useState<"controls" | "mapping">(wb.mapping ? "controls" : "mapping");
  const [showHist, setShowHist] = useState(false);
  const [minConf, setMinConf] = useState(0.5);
  const [draft, setDraft] = useState<Record<string, MappedAssumption>>(() => Object.fromEntries(wb.assumptions.map((a) => [a.key, { ...a, confirmed: !!wb.mapping || a.confidence >= 0.7 }])));
  const [group, setGroup] = useState<string>("all");

  const detected = useMemo(() => s.assumptions.filter((a) => (showHist || !a.isHistorical) && a.confidence >= minConf), [s.assumptions, showHist, minConf]);
  const controls = wb.assumptions.filter((a) => (wb.mapping ? a.confirmed : true));
  const groups = ["all", ...new Set(controls.map((a) => a.category))];
  const visible = controls.filter((a) => group === "all" || a.category === group);

  const saveMapping = () => {
    const assumptions = Object.values(draft).filter((a) => a.confirmed);
    ws.setMapping({ workbookId: s.id, assumptions, outputs: s.headline.map((h) => h.key), series: s.series.map((x) => x.id), confirmedAt: new Date().toISOString() });
    toast(`Mapping confirmed: ${assumptions.length} input(s). Historical actuals stay protected.`, "pos");
    setMode("controls");
  };

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
      <Panel
        title={
          <span className="flex items-center gap-2">
            {mode === "mapping" ? "Assumption mapping" : "Interactive assumptions"}
            {wb.mapping ? <Badge tone="pos">Confirmed {new Date(wb.mapping.confirmedAt!).toLocaleDateString()}</Badge> : <Badge tone="warn">Unconfirmed detection</Badge>}
          </span>
        }
        actions={<Seg size="xs" value={mode} onChange={setMode} options={[{ id: "controls", label: "Controls" }, { id: "mapping", label: "Mapping" }]} />}
      >
        {mode === "mapping" ? (
          <div>
            <div className="p-2 space-y-2 border-b border-border">
              <Callout>
                Detected from blue hardcode fonts, input sheets, labels, named ranges and formula dependencies. Only cells feeding other formulas are candidates; historical actuals are excluded by default. Confirm the inputs the analyst may change.
              </Callout>
              <div className="flex items-center gap-3 text-xs flex-wrap">
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={showHist} onChange={(e) => setShowHist(e.target.checked)} /> show historical actuals
                </label>
                <label className="flex items-center gap-1">
                  min confidence
                  <input type="range" min={0} max={0.9} step={0.05} value={minConf} onChange={(e) => setMinConf(+e.target.value)} />
                  <span className="font-mono">{minConf.toFixed(2)}</span>
                </label>
                <button className="btn-ghost" onClick={() => askClaude("Identify the key model assumptions in this workbook and flag any that look questionable. Use get_model_assumptions and inspect ranges where needed.")}>
                  <Sparkles size={12} /> Claude-assisted review
                </button>
                <button className="btn-primary ml-auto" onClick={saveMapping}>
                  <Check size={12} /> Confirm mapping
                </button>
              </div>
            </div>
            <div className="max-h-[520px] overflow-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th></th>
                    <th>Assumption</th>
                    <th>Period</th>
                    <th>Cell</th>
                    <th className="text-right">Value</th>
                    <th>Category</th>
                    <th className="text-right">Conf.</th>
                  </tr>
                </thead>
                <tbody>
                  {detected.map((a) => {
                    const d = draft[a.key] ?? { key: a.key, label: a.label, period: a.period, category: a.category, valueType: a.valueType, original: a.original, min: a.min, max: a.max, step: a.step, confirmed: false, source: "heuristic" as const, confidence: a.confidence, namedRange: a.namedRange };
                    return (
                      <tr key={a.key} className={cx(a.isHistorical && "opacity-60")} title={a.reasons.join(" · ")}>
                        <td>
                          <input type="checkbox" disabled={a.isHistorical} checked={!!draft[a.key]?.confirmed} onChange={(e) => setDraft((x) => ({ ...x, [a.key]: { ...d, confirmed: e.target.checked } }))} aria-label={`Confirm ${a.label}`} />
                        </td>
                        <td className="max-w-[220px] truncate">
                          <input className="bg-transparent w-full outline-none focus:bg-bg" value={d.label} onChange={(e) => setDraft((x) => ({ ...x, [a.key]: { ...d, label: e.target.value } }))} />
                        </td>
                        <td className="text-muted">{a.period ?? "—"}</td>
                        <td>
                          <button className="font-mono text-xs text-chart hover:underline" onClick={() => onSelectCell(a.key)}>{a.key}</button>
                        </td>
                        <td className="td-num">{fmtAssumption(a.original, a)}</td>
                        <td>
                          {a.isHistorical ? <Badge>historical</Badge> : <span className="text-xs text-muted">{a.category.replace(/_/g, " ")}</span>}
                          {a.namedRange && <Badge tone="chart">{a.namedRange}</Badge>}
                        </td>
                        <td className="td-num">{a.confidence.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-center gap-1.5 p-2 border-b border-border flex-wrap">
              <select className="input h-6" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Assumption category">
                {groups.map((g) => <option key={g} value={g}>{g === "all" ? "All categories" : g.replace(/_/g, " ")}</option>)}
              </select>
              <span className="text-2xs text-subtle">{visible.length} input(s){!wb.mapping && " · unconfirmed"}</span>
              <div className="ml-auto flex gap-1">
                <button className="btn" onClick={wb.doUndo} disabled={!wb.undo.length} title="Undo (⌘Z)">Undo</button>
                <button className="btn" onClick={wb.doRedo} disabled={!wb.redo.length} title="Redo (⌘⇧Z)">Redo</button>
                <button className="btn" onClick={wb.resetAll} disabled={!Object.keys(wb.overrides).length}>
                  <RotateCcw size={12} /> Reset all
                </button>
                <SaveScenarioButton wb={wb} />
              </div>
            </div>
            <div className="max-h-[560px] overflow-auto divide-y divide-border">
              {visible.map((a) => (
                <AssumptionControl key={a.key} wb={wb} a={a} onSelectCell={onSelectCell} />
              ))}
              {!visible.length && <div className="p-4 text-sm text-muted">No confirmed inputs. Open Mapping to confirm assumptions.</div>}
            </div>
          </div>
        )}
      </Panel>
      <div className="space-y-3 min-w-0">
        <SeriesChart wb={wb} />
        <ChangeLog wb={wb} />
      </div>
    </div>
  );
}

function AssumptionControl({ wb, a, onSelectCell }: { wb: Workbench; a: MappedAssumption; onSelectCell: (k: string) => void }) {
  const cur = wb.overrides[a.key];
  const value = typeof cur === "number" ? cur : a.original;
  const modified = typeof cur === "number" && cur !== a.original;
  const [text, setText] = useState<string | null>(null);
  const display = a.valueType === "percent" ? (value * 100).toFixed(2) : String(Number(value.toFixed(4)));
  const commit = () => {
    if (text === null) return;
    const n = Number(text);
    setText(null);
    if (!Number.isFinite(n)) return toast("Enter a number", "neg");
    wb.apply(a.key, a.valueType === "percent" ? n / 100 : n);
  };
  const min = Math.min(a.min, value);
  const max = Math.max(a.max, value);
  return (
    <div className={cx("px-3 py-2", modified && "bg-accent/5")}>
      <div className="flex items-center gap-2">
        <span className="text-sm truncate">{a.label}</span>
        {a.period && <span className="text-2xs text-subtle">{a.period}</span>}
        <button className="font-mono text-2xs text-subtle hover:text-chart ml-auto" onClick={() => onSelectCell(a.key)}>{a.key}</button>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <input type="range" className="flex-1 accent-[rgb(var(--accent))]" min={min} max={max} step={a.step} value={value} onChange={(e) => wb.apply(a.key, Number(e.target.value), false)} onMouseUp={(e) => wb.apply(a.key, Number((e.target as HTMLInputElement).value))} aria-label={a.label} />
        <input className="input w-20 h-6 text-right font-mono" value={text ?? display} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} aria-label={`${a.label} value`} />
        <span className="text-2xs text-subtle w-3">{a.valueType === "percent" ? "%" : a.valueType === "multiple" ? "x" : ""}</span>
        <button className="btn-ghost h-6 px-1" disabled={!modified} onClick={() => wb.apply(a.key, null)} title="Reset to original" aria-label="Reset">
          <RotateCcw size={11} />
        </button>
      </div>
      <div className="text-2xs text-subtle font-mono mt-0.5">
        original {fmtAssumption(a.original, a)} · range {fmtAssumption(min, a)}–{fmtAssumption(max, a)} · step {fmtAssumption(a.step, a)}
        {modified && <span className="text-accent"> · scenario {fmtAssumption(value, a)}</span>}
      </div>
    </div>
  );
}

function SaveScenarioButton({ wb }: { wb: Workbench }) {
  const ws = useWorkspace();
  const s = wb.session!;
  return (
    <button
      className="btn-primary"
      disabled={!Object.keys(wb.overrides).length}
      onClick={() => {
        const name = prompt("Scenario name", `Scenario ${ws.scenarios.filter((x) => x.workbookId === s.id).length + 1}`);
        if (!name) return;
        const reasoning = prompt("Analyst reasoning (optional)") ?? "";
        const edits = Object.fromEntries(Object.entries(wb.overrides).filter(([, v]) => typeof v === "number")) as Record<string, number>;
        const outputs = Object.fromEntries(s.headline.map((h) => [h.key, typeof s.engine.get(h.key) === "number" ? (s.engine.get(h.key) as number) : null]));
        ws.saveScenario({ id: uid("sc"), workbookId: s.id, name, kind: "custom", edits, outputs, calculatedAt: new Date().toISOString(), reasoning, status: "draft", exports: [] });
        toast(`Saved scenario “${name}”`, "pos");
      }}
    >
      <Save size={12} /> Save scenario
    </button>
  );
}

function ChangeLog({ wb }: { wb: Workbench }) {
  const s = wb.session!;
  const entries = Object.entries(wb.overrides);
  return (
    <Panel title={`Edited cells (${entries.length})`}>
      <div className="max-h-56 overflow-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Cell</th>
              <th className="text-right">Original</th>
              <th className="text-right">Scenario</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([k, v]) => (
              <tr key={k}>
                <td className="font-mono text-xs">{k}</td>
                <td className="td-num">{fmtCell(s.engine, k, s.engine.info(k).cached)}</td>
                <td className="td-num text-accent">{fmtCell(s.engine, k, v)}</td>
              </tr>
            ))}
            {!entries.length && (
              <tr>
                <td colSpan={3} className="text-center text-subtle py-3">No edits — showing the original model.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="px-3 py-1.5 text-2xs text-subtle border-t border-border">Undo stack: {wb.undo.length} · Last recalculation {wb.lastCalc ? `${wb.lastCalc.durationMs.toFixed(1)} ms, ${wb.lastCalc.evaluated} formulas, ${wb.lastCalc.errors.length} errors` : "—"}</div>
    </Panel>
  );
}
