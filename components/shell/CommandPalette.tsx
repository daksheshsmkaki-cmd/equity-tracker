"use client";
import { STATIC_SITE } from "@/lib/site";
import { REAL_COMPANIES } from "@/lib/store/seed";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAnalystContext } from "@/lib/store/context";
import { useWorkspace } from "@/lib/store/workspace";
import { METRICS } from "@/lib/data-providers/sec";
import { cx, toast } from "@/components/ui";

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette() {
  const { paletteOpen, setPalette, setRight, askClaude } = useAnalystContext();
  const router = useRouter();
  const ws = useWorkspace();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const [secHits, setSecHits] = useState<{ ticker: string; title: string; cik: number }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (paletteOpen) {
      setQ("");
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen || q.trim().length < 1) return setSecHits([]);
    const t = setTimeout(async () => {
      if (STATIC_SITE) return setSecHits(REAL_COMPANIES.filter((c) => c.ticker.startsWith(q.trim().toUpperCase()) || c.name.toUpperCase().includes(q.trim().toUpperCase())).map((c) => ({ ticker: c.ticker, title: c.name, cik: c.cik })));
      try {
        const r = await fetch(`/api/sec/search?q=${encodeURIComponent(q.trim())}`);
        if (r.ok) setSecHits((await r.json()).results ?? []);
      } catch {
        /* offline: palette still works with local items */
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q, paletteOpen]);

  const items = useMemo<Item[]>(() => {
    const go = (href: string) => () => {
      router.push(href);
      setPalette(false);
    };
    const base: Item[] = [
      { id: "nav-overview", group: "Navigate", label: "Research Overview", run: go("/") },
      { id: "nav-coverage", group: "Navigate", label: "Coverage Universe", run: go("/coverage") },
      { id: "nav-lab", group: "Navigate", label: "Model Laboratory", hint: "⌘⇧M", run: go("/lab") },
      { id: "nav-master", group: "Navigate", label: "Open Master Demonstration Model", run: go("/lab/model?id=wb-master") },
      { id: "nav-native", group: "Navigate", label: "Native DCF / reverse DCF", run: go("/lab/native") },
      { id: "nav-charts", group: "Navigate", label: "Chart Builder", run: go("/charts") },
      { id: "nav-thesis", group: "Navigate", label: "Investment Theses", run: go("/thesis") },
      { id: "nav-new-thesis", group: "Navigate", label: "Create investment thesis", run: go("/thesis/new") },
      { id: "nav-monitor", group: "Navigate", label: "Assumption Monitor & rule builder", run: go("/monitor") },
      { id: "nav-replay", group: "Navigate", label: "Historical replay (HCA 2024)", run: go("/replay") },
      { id: "nav-catalysts", group: "Navigate", label: "Catalysts & holding periods", run: go("/catalysts") },
      { id: "nav-alerts", group: "Navigate", label: "Alert Center", run: go("/alerts") },
      { id: "nav-reviews", group: "Navigate", label: "Holdings review generator", run: go("/reviews") },
      { id: "nav-sources", group: "Navigate", label: "Source library & notes", run: go("/sources") },
      { id: "nav-util", group: "Navigate", label: "Financial calculator & data transformer", run: go("/utilities") },
      { id: "cmd-claude", group: "Command", label: "Toggle Claude Analyst", hint: "⌘.", run: () => { const s = useAnalystContext.getState(); setRight(!(s.rightOpen && s.rightTab === "claude"), "claude"); setPalette(false); } },
      { id: "cmd-theme", group: "Command", label: `Switch to ${ws.settings.theme === "dark" ? "light" : "dark"} theme`, run: () => { ws.setTheme(ws.settings.theme === "dark" ? "light" : "dark"); setPalette(false); } },
      { id: "cmd-sync", group: "Command", label: "Run monitoring pass", run: () => { const r = ws.sync(); toast(`${r.created} new alert(s)`, "pos"); setPalette(false); } },
      { id: "cmd-reset", group: "Command", label: "Reset demonstration workspace", run: () => { ws.reset(); toast("Demo workspace reset", "pos"); setPalette(false); router.push("/"); } },
    ];
    const companies: Item[] = ws.coverage.map((c) => ({ id: `co-${c.ticker}`, group: "Coverage", label: `${c.ticker} — ${c.name}`, hint: c.dataBasis === "synthetic" ? "synthetic" : "SEC", run: go(`/company?t=${encodeURIComponent(c.ticker)}`) }));
    const metricItems: Item[] = METRICS.slice(0, 40).flatMap((m) => {
      const ticker = useAnalystContext.getState().ctx.ticker ?? "HCA";
      return [{ id: `m-${m.id}`, group: "Metrics", label: `${m.label} — ${ticker}`, hint: m.statement, run: go(`/company?t=${encodeURIComponent(ticker)}&tab=financials&metric=${m.id}`) }];
    });
    const sec: Item[] = secHits
      .filter((h) => !ws.coverage.some((c) => c.ticker === h.ticker))
      .slice(0, 8)
      .map((h) => ({ id: `sec-${h.ticker}`, group: "SEC EDGAR", label: `${h.ticker} — ${h.title}`, hint: "open from SEC", run: go(`/company?t=${encodeURIComponent(h.ticker)}`) }));
    const ask: Item[] = q.trim().length > 8 ? [{ id: "ask", group: "Claude", label: `Ask Claude: “${q.trim()}”`, run: () => { askClaude(q.trim()); setPalette(false); } }] : [];
    return [...companies, ...sec, ...base, ...metricItems, ...ask];
  }, [ws, router, setPalette, setRight, secHits, q, askClaude]);

  const filtered = useMemo(() => {
    const n = q.toLowerCase().trim();
    if (!n) return items.filter((i) => i.group !== "Metrics").slice(0, 30);
    return items.filter((i) => i.label.toLowerCase().includes(n) || i.group.toLowerCase().includes(n)).slice(0, 40);
  }, [items, q]);

  if (!paletteOpen) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-[12vh] px-4" onMouseDown={() => setPalette(false)}>
      <div className="panel w-full max-w-xl shadow-2xl" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <input
          ref={inputRef}
          className="w-full h-10 px-3 bg-transparent border-b border-border text-md outline-none"
          placeholder="Search tickers, companies, metrics, commands…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIdx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIdx((i) => Math.min(i + 1, filtered.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter") filtered[idx]?.run();
            else if (e.key === "Escape") setPalette(false);
          }}
        />
        <div className="max-h-[50vh] overflow-auto py-1">
          {filtered.map((it, i) => (
            <button key={it.id} className={cx("w-full flex items-center gap-2 px-3 h-8 text-sm text-left", i === idx ? "bg-elevated text-fg" : "text-muted")} onMouseEnter={() => setIdx(i)} onClick={it.run}>
              <span className="label w-20 shrink-0">{it.group}</span>
              <span className="truncate">{it.label}</span>
              {it.hint && <span className="ml-auto text-2xs text-subtle font-mono">{it.hint}</span>}
            </button>
          ))}
          {!filtered.length && <div className="px-3 py-4 text-sm text-subtle">No matches</div>}
        </div>
      </div>
    </div>
  );
}
