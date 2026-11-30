"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Copy, Download, FileText, Printer, Sparkles } from "lucide-react";
import { PageHeader, useHydrated } from "@/components/shell/AppShell";
import { Field, Panel, Seg, Spinner, toast } from "@/components/ui";
import { Markdown } from "@/components/Markdown";
import { useWorkspace } from "@/lib/store/workspace";
import { useAnalystContext } from "@/lib/store/context";
import { useQuotes } from "@/features/research/useQuotes";
import { holdingsReviewMarkdown, postmortemMarkdown } from "@/lib/reports/holdings";
import { copyText, download, today } from "@/lib/format";
import { downloadWorkbook } from "@/lib/export/xlsx";

function markdownToHtml(md: string, title: string) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = md.split("\n");
  let html = "";
  let inTable = false;
  for (const l of lines) {
    if (/^\|/.test(l)) {
      if (/^\|[\s:|-]+\|$/.test(l)) continue;
      const cells = l.replace(/^\||\|$/g, "").split("|").map((c) => esc(c.trim()));
      html += `${inTable ? "" : "<table>"}<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
      inTable = true;
      continue;
    }
    if (inTable) {
      html += "</table>";
      inTable = false;
    }
    const b = (s: string) => esc(s).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/_([^_]+)_/g, "<i>$1</i>").replace(/`([^`]+)`/g, "<code>$1</code>");
    if (l.startsWith("# ")) html += `<h1>${b(l.slice(2))}</h1>`;
    else if (l.startsWith("## ")) html += `<h2>${b(l.slice(3))}</h2>`;
    else if (l.startsWith("- ")) html += `<li>${b(l.slice(2))}</li>`;
    else if (l.trim()) html += `<p>${b(l)}</p>`;
  }
  if (inTable) html += "</table>";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12px/1.5 Arial,sans-serif;color:#111;max-width:780px;margin:32px auto;padding:0 16px}h1{font-size:18px;color:#1F3864;border-bottom:2px solid #1F3864;padding-bottom:4px}h2{font-size:13px;color:#1F3864;margin-top:18px;text-transform:uppercase;letter-spacing:.04em}table{border-collapse:collapse;width:100%;margin:6px 0}td{border-bottom:1px solid #ddd;padding:3px 6px}tr:first-child td{font-weight:bold;background:#f2f2f2}li{margin-left:16px}code{font-size:11px}@media print{body{margin:0}}</style></head><body>${html}<p style="color:#777;font-size:10px;margin-top:24px">Equity Tracker · Developed by Dakshesh Kaki</p></body></html>`;
}

function ReviewsInner() {
  const hydrated = useHydrated();
  const ws = useWorkspace();
  const quotes = useQuotes();
  const params = useSearchParams();
  const { setCtx, askClaude } = useAnalystContext();
  const [kind, setKind] = useState<"review" | "postmortem">("review");
  const [ticker, setTicker] = useState(params.get("ticker") ?? ws.theses[0]?.ticker ?? "SYN.MHP");
  const [from, setFrom] = useState("2026-08-01");
  const [to, setTo] = useState(today());
  const [md, setMd] = useState("");
  const [mode, setMode] = useState<"edit" | "preview">("preview");
  useEffect(() => setCtx({ page: "reviews", ticker }), [ticker, setCtx]);
  if (!hydrated) return <Spinner />;
  const q = quotes[ticker];
  const generate = () => {
    const t = ws.theses.find((x) => x.ticker === ticker);
    const text = kind === "review" ? holdingsReviewMarkdown(ws, ticker, from, to, q ? { value: q.price, basis: q.basis, asOf: q.asOf } : undefined) : t ? postmortemMarkdown(ws, t.id, q?.price) : "No thesis for this company.";
    setMd(text);
    toast("Draft generated from workspace data — edit before exporting", "pos");
  };
  const title = `${kind === "review" ? "Holdings Review" : "Postmortem"} ${ticker} ${to}`;
  return (
    <div className="pb-6">
      <PageHeader title="Holdings Reviews & Postmortems" sub="Concise, source-linked review drafts built from monitored data. Edit everything before export." />
      <div className="px-4 grid xl:grid-cols-[300px_minmax(0,1fr)] gap-3">
        <Panel title="Inputs">
          <div className="p-3 space-y-2">
            <Seg value={kind} onChange={setKind} options={[{ id: "review", label: "Holdings review" }, { id: "postmortem", label: "Postmortem" }]} />
            <Field label="Company"><select className="input" value={ticker} onChange={(e) => setTicker(e.target.value)}>{ws.coverage.map((c) => <option key={c.ticker}>{c.ticker}</option>)}</select></Field>
            {kind === "review" && (
              <>
                <Field label="From (previous review)"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
                <Field label="To"><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
              </>
            )}
            <button className="btn-primary w-full justify-center" onClick={generate}><FileText size={13} /> Generate draft</button>
            <button className="btn w-full justify-center" onClick={() => askClaude(`Draft concise holdings review commentary for ${ticker} for ${from} to ${to}: developments, actual vs forecast, thesis progression, contradictory evidence, catalysts, valuation and remaining horizon. Use generate_research_report and cite sources. Keep it under 300 words.`)}><Sparkles size={12} /> Claude commentary</button>
            <div className="text-2xs text-subtle">Saved reviews: {ws.reviews.filter((r) => r.ticker === ticker).length}</div>
            {ws.reviews.filter((r) => r.ticker === ticker).slice(0, 5).map((r) => <button key={r.id} className="block text-xs text-chart hover:underline" onClick={() => setMd(r.markdown)}>{r.createdAt} review</button>)}
          </div>
        </Panel>
        <Panel
          title={title}
          actions={
            md && (
              <>
                <Seg size="xs" value={mode} onChange={setMode} options={[{ id: "preview", label: "Preview" }, { id: "edit", label: "Edit" }]} />
                <button className="btn-ghost" onClick={async () => toast((await copyText(md)) ? "Copied Markdown" : "Clipboard unavailable")}><Copy size={12} /></button>
                <button className="btn-ghost" onClick={() => download(`${title.replace(/\s+/g, "_")}.md`, md, "text/markdown")}>MD</button>
                <button className="btn-ghost" onClick={() => download(`${title.replace(/\s+/g, "_")}.html`, markdownToHtml(md, title), "text/html")}>HTML</button>
                <button className="btn-ghost" title="Opens a print view; choose 'Save as PDF' in the print dialog" onClick={() => { const w = window.open("", "_blank"); if (w) { w.document.write(markdownToHtml(md, title)); w.document.close(); w.focus(); w.print(); } }}><Printer size={12} /> PDF</button>
                <button className="btn-ghost" onClick={() => downloadWorkbook(title.replace(/\s+/g, "_"), [{ name: "Review", title, columns: [{ header: "Review text", width: 120 }], rows: md.split("\n").map((l) => [l]), source: "Equity Tracker holdings review" }])}><Download size={12} /> XLSX</button>
                <button className="btn" onClick={() => { kind === "review" ? ws.addReview(ticker, md) : ws.addPostmortem(ws.theses.find((t) => t.ticker === ticker)?.id ?? "", md); toast("Saved", "pos"); }}>Save</button>
              </>
            )
          }
        >
          {md ? mode === "edit" ? <textarea className="w-full min-h-[600px] bg-bg p-3 font-mono text-xs outline-none" value={md} onChange={(e) => setMd(e.target.value)} aria-label="Review markdown" /> : <div className="p-4 max-w-3xl"><Markdown text={md} /></div> : <div className="p-6 text-sm text-muted">Choose a company and period, then generate a draft.</div>}
        </Panel>
      </div>
    </div>
  );
}

export default function ReviewsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <ReviewsInner />
    </Suspense>
  );
}
