"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Field, Panel } from "@/components/ui";
import type { Pillar, ThesisContent } from "@/lib/store/types";
import { uid } from "@/lib/format";

export const emptyContent = (): ThesisContent => ({
  title: "",
  summary: "",
  marketExpectations: "",
  variantPerception: "",
  risks: [""],
  invalidation: "",
  exitCriteria: "Exit review when the price target is reached on fresh data, an invalidation condition is met, or the holding period expires.",
  initialPriceTarget: null,
  expectedReturn: null,
  pillars: [{ id: uid("p"), claim: "" }],
});

export function ThesisForm({ value, onChange, metrics }: { value: ThesisContent; onChange: (c: ThesisContent) => void; metrics: string[] }) {
  const set = <K extends keyof ThesisContent>(k: K, v: ThesisContent[K]) => onChange({ ...value, [k]: v });
  const setPillar = (i: number, p: Partial<Pillar>) => set("pillars", value.pillars.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const [open, setOpen] = useState<string | null>(value.pillars[0]?.id ?? null);
  return (
    <div className="space-y-3">
      <Panel title="Investment summary">
        <div className="p-3 grid md:grid-cols-2 gap-3">
          <Field label="Thesis title"><input className="input" value={value.title} onChange={(e) => set("title", e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Initial price target ($)"><input className="input font-mono" type="number" step="any" value={value.initialPriceTarget ?? ""} onChange={(e) => set("initialPriceTarget", e.target.value === "" ? null : +e.target.value)} /></Field>
            <Field label="Expected return" hint="decimal, e.g. 0.18"><input className="input font-mono" type="number" step="any" value={value.expectedReturn ?? ""} onChange={(e) => set("expectedReturn", e.target.value === "" ? null : +e.target.value)} /></Field>
          </div>
          <Field label="Summary"><textarea className="input h-20 py-1" value={value.summary} onChange={(e) => set("summary", e.target.value)} /></Field>
          <Field label="Market expectations (what is priced in)"><textarea className="input h-20 py-1" value={value.marketExpectations} onChange={(e) => set("marketExpectations", e.target.value)} /></Field>
          <Field label="Variant perception"><textarea className="input h-16 py-1" value={value.variantPerception} onChange={(e) => set("variantPerception", e.target.value)} /></Field>
          <Field label="Thesis invalidation conditions"><textarea className="input h-16 py-1" value={value.invalidation} onChange={(e) => set("invalidation", e.target.value)} /></Field>
          <Field label="Exit review criteria"><textarea className="input h-14 py-1" value={value.exitCriteria} onChange={(e) => set("exitCriteria", e.target.value)} /></Field>
          <Field label="Risks (one per line)"><textarea className="input h-14 py-1" value={value.risks.join("\n")} onChange={(e) => set("risks", e.target.value.split("\n"))} /></Field>
        </div>
      </Panel>
      <Panel title={`Thesis pillars (${value.pillars.length})`} actions={<button className="btn-ghost" onClick={() => { const p = { id: uid("p"), claim: "" }; set("pillars", [...value.pillars, p]); setOpen(p.id); }}><Plus size={12} /> Add pillar</button>}>
        <div className="divide-y divide-border">
          {value.pillars.map((p, i) => (
            <div key={p.id} className="p-3 space-y-2">
              <div className="flex gap-2 items-center">
                <span className="label w-6">P{i + 1}</span>
                <input className="input flex-1" placeholder="Claim (testable, e.g. 'Same-facility visit growth ≥ 3%')" value={p.claim} onChange={(e) => setPillar(i, { claim: e.target.value })} />
                <button className="btn-ghost" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Less" : "Details"}</button>
                <button className="btn-ghost" disabled={value.pillars.length <= 1} onClick={() => set("pillars", value.pillars.filter((x) => x.id !== p.id))} aria-label="Remove pillar"><Trash2 size={12} /></button>
              </div>
              {open === p.id && (
                <div className="grid md:grid-cols-2 gap-2 pl-8">
                  <Field label="Supporting reasoning"><textarea className="input h-14 py-1" value={p.reasoning ?? ""} onChange={(e) => setPillar(i, { reasoning: e.target.value })} /></Field>
                  <Field label="Financial implication"><textarea className="input h-14 py-1" value={p.financialImplication ?? ""} onChange={(e) => setPillar(i, { financialImplication: e.target.value })} /></Field>
                  <Field label="Required evidence"><input className="input" value={p.requiredEvidence ?? ""} onChange={(e) => setPillar(i, { requiredEvidence: e.target.value })} /></Field>
                  <Field label="Contradictory evidence to watch"><input className="input" value={p.contradictoryEvidence ?? ""} onChange={(e) => setPillar(i, { contradictoryEvidence: e.target.value })} /></Field>
                  <Field label="Linked metric">
                    <select className="input" value={p.linkedMetric ?? ""} onChange={(e) => setPillar(i, { linkedMetric: e.target.value || undefined })}>
                      <option value="">—</option>
                      {metrics.map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </Field>
                  <Field label="Linked model cell" hint="e.g. Assumptions!F10"><input className="input font-mono" value={p.linkedCell ?? ""} onChange={(e) => setPillar(i, { linkedCell: e.target.value })} /></Field>
                  <Field label="Target period"><input className="input" value={p.targetPeriod ?? ""} onChange={(e) => setPillar(i, { targetPeriod: e.target.value })} /></Field>
                  <Field label="Pillar invalidation"><input className="input" value={p.invalidation ?? ""} onChange={(e) => setPillar(i, { invalidation: e.target.value })} /></Field>
                </div>
              )}
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
