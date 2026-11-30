"use client";
import { STATIC_SITE } from "@/lib/site";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bot, ChevronDown, ChevronRight, Send, ShieldCheck, Square, Wrench } from "lucide-react";
import { useAnalystContext } from "@/lib/store/context";
import { useWorkspace } from "@/lib/store/workspace";
import { executeTool, useProposals, type Proposal, type ToolCallLog } from "@/lib/claude/executor";
import { demoAnalyst } from "@/lib/claude/demo";
import { Markdown } from "@/components/Markdown";
import { Badge, cx, toast } from "@/components/ui";
import { fmtVal } from "./fmt";
import { uid } from "@/lib/format";

type ApiBlock = { type: string; [k: string]: any };
type ApiMessage = { role: "user" | "assistant"; content: string | ApiBlock[] };

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  logs: ToolCallLog[];
  mode: "live" | "demo" | "error";
  usage?: { input: number; output: number; cacheRead?: number | null };
  model?: string;
}

const QUICK: Record<string, string[]> = {
  workbook: [
    "Explain how the selected assumption flows to the price target",
    "What happens to my price target if revenue growth slows by 300 basis points and EBITDA margins decline by 150 basis points?",
    "Identify questionable assumptions in this model",
    "Suggest bull and bear scenarios with specific cell edits",
  ],
  company: ["Explain the business model and revenue drivers", "Analyse cash conversion and margins over the last three years", "Suggest comparable companies and explain why", "List diligence questions"],
  thesis: ["Challenge this investment thesis", "Identify supporting and contradictory evidence", "Evaluate catalyst progress", "Draft holdings review commentary"],
  earnings: ["Compare the latest results with forecasts", "Which assumptions are affected by the latest earnings?", "Suggest forecast revisions with reasoning"],
  default: ["What happens to my price target if revenue growth slows by 300 basis points and EBITDA margins decline by 150 basis points?", "Challenge the SYN.MHP thesis", "Explain HCA's business model and revenue drivers"],
};

export function ClaudePanel() {
  const { ctx, consumePrompt, claudePrompt, setCtx } = useAnalystContext();
  const settings = useWorkspace((s) => s.settings);
  const setSetting = useWorkspace((s) => s.setSetting);
  const [status, setStatus] = useState<{ configured: boolean; model: string | null } | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [history, setHistory] = useState<ApiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const proposals = useProposals((s) => s.items);

  useEffect(() => {
    if (STATIC_SITE) {
      setStatus({ configured: false, model: null });
      return;
    }
    fetch("/api/claude")
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus({ configured: false, model: null }));
  }, []);

  useEffect(() => {
    if (claudePrompt) {
      const p = consumePrompt();
      if (p) send(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claudePrompt]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [entries, proposals.length]);

  const kind = ctx.workbookId ? "workbook" : ctx.page === "thesis" || ctx.thesisId ? "thesis" : ctx.page === "earnings" || ctx.page === "replay" ? "earnings" : ctx.ticker ? "company" : "default";

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setInput("");
    setBusy(true);
    abort.current = false;
    const user: ChatEntry = { id: uid("m"), role: "user", text, logs: [], mode: status?.configured ? "live" : "demo" };
    setEntries((e) => [...e, user]);
    try {
      if (!status?.configured) {
        const r = await demoAnalyst(text, ctx);
        setEntries((e) => [...e, { id: uid("m"), role: "assistant", text: r.text, logs: r.logs, mode: "demo" }]);
        return;
      }
      let msgs: ApiMessage[] = [...history, { role: "user", content: text }];
      const logs: ToolCallLog[] = [];
      let finalText = "";
      let usage = { input: 0, output: 0, cacheRead: 0 as number | null };
      let model = status.model ?? undefined;
      for (let step = 0; step < 8; step++) {
        if (abort.current) throw new Error("Stopped by analyst");
        const res = await fetch("/api/claude", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: msgs, context: { ...ctx, today: new Date().toISOString().slice(0, 10) }, permissions: { modelData: settings.allowModelDataToClaude, research: settings.allowResearchToClaude } }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
        if (j.mode === "unconfigured") throw new Error(j.message);
        model = j.model;
        usage = { input: usage.input + j.usage.input_tokens, output: usage.output + j.usage.output_tokens, cacheRead: (usage.cacheRead ?? 0) + (j.usage.cache_read_input_tokens ?? 0) };
        const content = j.content as ApiBlock[];
        msgs = [...msgs, { role: "assistant", content }];
        finalText += content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
        if (j.stop_reason === "refusal") {
          finalText += "\n\n_Claude declined this request._";
          break;
        }
        if (j.stop_reason === "max_tokens") {
          finalText += "\n\n_Response truncated (max tokens)._";
          break;
        }
        const uses = content.filter((b) => b.type === "tool_use");
        if (j.stop_reason !== "tool_use" || !uses.length) break;
        const results = await Promise.all(
          uses.map(async (u) => {
            const r = await executeTool(u.name, u.input);
            logs.push(r.log);
            return { type: "tool_result", tool_use_id: u.id, content: r.content, is_error: r.isError };
          }),
        );
        msgs = [...msgs, { role: "user", content: results }];
        setEntries((e) => [...e.filter((x) => x.id !== "progress"), { id: "progress", role: "assistant", text: finalText || "_Working…_", logs: [...logs], mode: "live" }]);
      }
      setHistory(msgs.slice(-30));
      setEntries((e) => [...e.filter((x) => x.id !== "progress"), { id: uid("m"), role: "assistant", text: finalText.trim() || "_(no text response)_", logs, mode: "live", usage, model }]);
    } catch (err) {
      setEntries((e) => [...e.filter((x) => x.id !== "progress"), { id: uid("m"), role: "assistant", text: `**Error:** ${err instanceof Error ? err.message : String(err)}`, logs: [], mode: "error" }]);
    } finally {
      setBusy(false);
    }
  }

  const onCellRef = (ref: string) => {
    const wb = ctx.workbookId ?? "wb-master";
    setCtx({ selectedCell: ref });
    router.push(`/lab/model?id=${wb}&cell=${encodeURIComponent(ref)}`);
  };

  const pending = proposals.filter((p) => p.status === "pending");

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-3 py-2 border-b border-border space-y-1.5">
        <div className="flex items-center gap-2">
          <Bot size={14} className="text-accent" />
          <span className="text-sm font-medium">Claude Analyst</span>
          {status === null ? <Badge>checking…</Badge> : status.configured ? <Badge tone="pos">Live · {status.model}</Badge> : <Badge tone="warn">Deterministic demo</Badge>}
        </div>
        <div className="flex flex-wrap gap-1">
          {ctx.ticker && <Badge tone="chart">{ctx.ticker}</Badge>}
          {ctx.workbookName && <Badge tone="chart">{ctx.workbookName}</Badge>}
          {ctx.selectedCell && <Badge tone="chart">{ctx.selectedCell}</Badge>}
          {ctx.thesisId && <Badge tone="chart">thesis</Badge>}
          <Badge tone="muted">{ctx.page}</Badge>
        </div>
        <div className="flex items-center gap-3 text-2xs text-muted">
          <ShieldCheck size={11} />
          <label className="flex items-center gap-1" title="Uploaded (private) workbooks are only sent when enabled. Sample models are synthetic and always shareable.">
            <input type="checkbox" checked={settings.allowModelDataToClaude} onChange={(e) => setSetting("allowModelDataToClaude", e.target.checked)} /> Share private workbook data
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={settings.allowResearchToClaude} onChange={(e) => setSetting("allowResearchToClaude", e.target.checked)} /> Share research docs
          </label>
        </div>
      </div>

      <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-3">
        {!entries.length && (
          <div className="space-y-2">
            <div className="text-xs text-muted">
              {status?.configured
                ? "Claude reads the active company, workbook or thesis through authorised tools. Calculations always come from the workbook engine."
                : "No ANTHROPIC_API_KEY is configured, so responses are deterministic templates filled by the same tools. They are labelled and never presented as live AI output."}
            </div>
            <div className="label pt-1">Suggested</div>
            {(QUICK[kind] ?? QUICK.default).map((q) => (
              <button key={q} onClick={() => send(q)} className="block w-full text-left text-sm text-muted hover:text-fg border border-border rounded px-2 py-1.5 hover:bg-elevated">
                {q}
              </button>
            ))}
          </div>
        )}
        {entries.map((e) => (
          <div key={e.id} className={cx(e.role === "user" ? "ml-6" : "")}>
            {e.role === "user" ? (
              <div className="bg-elevated border border-border rounded px-2 py-1.5 text-sm">{e.text}</div>
            ) : (
              <div className={cx("text-sm", e.mode === "error" && "text-neg")}>
                <Markdown text={e.text} onCellRef={onCellRef} />
                {e.logs.length > 0 && <ToolLogs logs={e.logs} />}
                <div className="flex gap-2 text-2xs text-subtle mt-1">
                  {e.mode === "live" && <span>Generated by {e.model ?? "Claude"} · AI interpretation</span>}
                  {e.mode === "demo" && <span>Deterministic template · not AI-generated</span>}
                  {e.usage && (
                    <span className="font-mono">
                      {e.usage.input.toLocaleString()} in / {e.usage.output.toLocaleString()} out{e.usage.cacheRead ? ` · ${e.usage.cacheRead.toLocaleString()} cached` : ""}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
        {pending.map((p) => (
          <ProposalCard key={p.id} p={p} />
        ))}
        {busy && <div className="text-xs text-muted">Working… (tool calls run locally against your workspace)</div>}
      </div>

      <form
        className="border-t border-border p-2 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <textarea
          className="input h-auto min-h-[56px] flex-1 py-1.5 resize-none"
          placeholder={kind === "workbook" ? "Ask about this model, e.g. 'what if WACC rises 50 bps?'" : "Ask Claude Analyst…"}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
          aria-label="Message Claude Analyst"
        />
        <div className="flex flex-col gap-1">
          <button type="submit" className="btn-primary h-7" disabled={busy || !input.trim()} aria-label="Send">
            <Send size={13} />
          </button>
          {busy && (
            <button type="button" className="btn h-7" onClick={() => (abort.current = true)} aria-label="Stop">
              <Square size={11} />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function ToolLogs({ logs }: { logs: ToolCallLog[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1.5 border border-border rounded">
      <button className="w-full flex items-center gap-1 px-2 h-6 text-2xs text-muted" onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <Wrench size={11} /> {logs.length} tool call(s) · validated
      </button>
      {open && (
        <div className="px-2 pb-1.5 space-y-0.5">
          {logs.map((l) => (
            <div key={l.id} className={cx("font-mono text-2xs", l.ok ? "text-muted" : "text-neg")}>
              {l.ok ? "✓" : "✗"} {l.summary} <span className="text-subtle">{l.ms}ms</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProposalCard({ p }: { p: Proposal }) {
  const setStatus = useProposals((s) => s.setStatus);
  const ws = useWorkspace();
  const router = useRouter();
  if (p.kind === "forecast_revision") {
    return (
      <div className="border border-accent/40 rounded p-2 bg-accent/5 text-sm space-y-1.5">
        <div className="flex items-center gap-2">
          <Badge tone="accent">Proposed forecast revision</Badge>
          <span className="text-2xs text-subtle">requires approval</span>
        </div>
        <div>
          {p.label}: <span className="font-mono">{fmtVal(p.from)}</span> → <span className="font-mono text-accent">{fmtVal(p.to)}</span>
        </div>
        <div className="text-xs text-muted">{p.reasoning}</div>
        <div className="flex gap-1.5">
          <button
            className="btn-primary"
            onClick={() => {
              ws.reviseForecast(p.forecastId, p.to, p.reasoning, "claude_suggestion");
              setStatus(p.id, "approved");
              toast("Forecast revision approved; original forecast preserved", "pos");
            }}
          >
            Approve
          </button>
          <button className="btn" onClick={() => setStatus(p.id, "rejected")}>
            Reject
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="border border-accent/40 rounded p-2 bg-accent/5 text-sm space-y-1.5">
      <div className="flex items-center gap-2">
        <Badge tone="accent">Proposed cell edits</Badge>
        <span className="text-2xs text-subtle truncate">{p.scenarioName}</span>
      </div>
      <table className="tbl text-2xs">
        <thead>
          <tr>
            <th>Cell</th>
            <th>Assumption</th>
            <th className="text-right">Original</th>
            <th className="text-right">Proposed</th>
          </tr>
        </thead>
        <tbody>
          {p.edits.slice(0, 12).map((e) => (
            <tr key={e.cell} title={e.reasoning}>
              <td className="font-mono">{e.cell}</td>
              <td className="truncate max-w-[110px]">{e.label}</td>
              <td className="td-num">{fmtVal(e.original)}</td>
              <td className="td-num text-accent">{fmtVal(e.proposed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-2xs text-muted">Calculated effect (workbook engine):</div>
      {p.effect.slice(0, 6).map((e) => (
        <div key={e.key} className="flex justify-between text-xs">
          <span className="truncate">{e.label}</span>
          <span className="font-mono">
            {fmtVal(e.before)} → <span className="text-fg">{fmtVal(e.after)}</span>
          </span>
        </div>
      ))}
      <div className="flex gap-1.5 pt-1">
        <button
          className="btn-primary"
          onClick={() => {
            ws.saveScenario({
              id: uid("sc"),
              workbookId: p.workbookId,
              name: p.scenarioName,
              kind: "custom",
              edits: Object.fromEntries(p.edits.map((e) => [e.cell, e.proposed])),
              outputs: Object.fromEntries(p.effect.map((e) => [e.key, typeof e.after === "number" ? e.after : null])),
              calculatedAt: new Date().toISOString(),
              reasoning: p.edits.map((e) => `${e.cell}: ${e.reasoning}`).join("\n"),
              claudeSuggestion: p.origin === "claude" ? "Proposed by Claude" : "Proposed by deterministic demo",
              status: "approved",
              exports: [],
            });
            setStatus(p.id, "approved");
            toast("Scenario approved and saved. Original workbook unchanged.", "pos");
            router.push(`/lab/model?id=${p.workbookId}&tab=scenarios`);
          }}
        >
          Approve & save scenario
        </button>
        <button className="btn" onClick={() => setStatus(p.id, "rejected")}>
          Reject
        </button>
      </div>
    </div>
  );
}
