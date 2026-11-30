import type { WorkspaceData } from "@/lib/store/types";
import { assumptionView, STATUS_LABEL } from "@/lib/monitoring/assumptions";
import { describeCondition } from "@/lib/rule-engine";
import { fmtBps, fmtByUnit, fmtDate, fmtPct, fmtUsd } from "@/lib/format";
import { forecastError } from "@/lib/financial-engine";

/** Deterministic, concise holdings review in Markdown. Every number comes from workspace data. */
export function holdingsReviewMarkdown(ws: WorkspaceData, ticker: string, from: string, to: string, price?: { value: number; basis: string; asOf: string }): string {
  const t = ws.theses.find((x) => x.ticker === ticker);
  const cov = ws.coverage.find((c) => c.ticker === ticker);
  const inRange = (d: string) => d >= from && d <= to;
  const obs = ws.observations.filter((o) => o.company === ticker);
  const newObs = obs.filter((o) => inRange(o.filed));
  const alerts = ws.alerts.filter((a) => a.ticker === ticker && inRange(a.createdAt));
  const forecasts = t ? ws.forecasts.filter((f) => f.thesisId === t.id) : [];
  const views = t ? forecasts.map((f) => assumptionView(ws, f, ticker)) : [];
  const catalysts = ws.catalysts.filter((c) => c.ticker === ticker);
  const evidence = ws.evidence.filter((e) => e.ticker === ticker);
  const questions = [...ws.notes.filter((n) => n.ticker === ticker && (n.kind === "question" || n.kind === "task") && !n.done).map((n) => n.title), ...ws.kpis.filter((k) => k.ticker === ticker && !k.disclosed).map((k) => k.diligenceQuestion ?? k.label)];
  const synthetic = cov?.dataBasis === "synthetic";
  const L: string[] = [];
  L.push(`# Holdings Review — ${cov?.name ?? ticker} (${ticker})`);
  L.push(`Review period ${fmtDate(from)} – ${fmtDate(to)} · prepared ${fmtDate(new Date().toISOString())}${synthetic ? " · **SYNTHETIC data (fictional company)**" : ""}`);
  L.push("");
  if (t) {
    L.push(`**Thesis:** ${t.draft.title} (v${t.versions.length}, ${t.status}). Price target ${fmtUsd(t.currentPriceTarget)} (original ${fmtUsd(t.baseline?.currentPriceTarget)})${price ? ` vs price ${fmtUsd(price.value)} (${price.basis}, ${price.asOf}) → ${fmtPct(t.currentPriceTarget ? t.currentPriceTarget / price.value - 1 : null)} implied upside` : ""}.`);
    L.push("");
  }
  L.push("## Developments since previous review");
  if (newObs.length) for (const o of newObs.slice(0, 12)) L.push(`- ${o.period} ${o.metric.replace(/_/g, " ")}: ${fmtByUnit(o.value, o.unit, 2)} (${o.basis}, filed ${o.filed}; ${o.source})`);
  else L.push("- No new reported observations in the period.");
  for (const a of alerts.filter((x) => x.category === "guidance_change")) L.push(`- Guidance: ${a.explanation}`);
  L.push("");
  L.push("## Actual vs forecast");
  L.push("| Metric | Original | Current | Latest actual | Variance | Status |");
  L.push("|---|---:|---:|---:|---:|---|");
  for (const v of views) L.push(`| ${v.forecast.label} | ${fmtByUnit(v.forecast.original, v.forecast.unit, 2)} | ${fmtByUnit(v.forecast.current, v.forecast.unit, 2)} | ${v.latest ? `${fmtByUnit(v.latest.value, v.latest.unit, 2)} (${v.latest.period})` : "—"} | ${fmtBps(v.varianceBps)} | ${STATUS_LABEL[v.status]} |`);
  if (!views.length) L.push("| — | | | | | |");
  L.push("");
  L.push("## Thesis progression");
  const supported = views.filter((v) => ["on_track", "ahead", "achieved"].includes(v.status));
  const weak = views.filter((v) => ["below", "breached"].includes(v.status));
  L.push(`- Supported: ${supported.map((v) => v.forecast.label).join("; ") || "none"}`);
  L.push(`- Weakening / breached: ${weak.map((v) => `${v.forecast.label} (${fmtBps(v.varianceBps)})`).join("; ") || "none"}`);
  const sup = evidence.filter((e) => e.classification === "supporting").length;
  const con = evidence.filter((e) => e.classification === "contradictory").length;
  L.push(`- Evidence ledger: ${sup} supporting, ${con} contradictory, ${evidence.length - sup - con} neutral/inconclusive`);
  L.push("");
  L.push("## Catalysts");
  for (const c of catalysts) L.push(`- ${c.name} — ${c.status.replace(/_/g, " ")} (window ${c.expectedStart} – ${c.expectedEnd}); event ${c.stages.eventOccurred ?? "—"}, impact ${c.stages.impactObserved ?? "—"}, market recognition ${c.stages.marketRecognition?.replace(/_/g, " ") ?? "not assessed"}`);
  if (!catalysts.length) L.push("- None tracked.");
  L.push("");
  L.push("## Valuation & horizon");
  if (t) {
    const revs = t.versions.filter((v) => v.version > 1).map((v) => `v${v.version} ${v.at}: PT ${fmtUsd(v.currentPriceTarget)} — ${v.reason}`);
    L.push(`- Price target revisions: ${revs.join("; ") || "none since approval"}`);
    if (t.position) {
      const days = Math.round((Date.parse(t.position.currentReviewDate) - Date.parse(to)) / 86400000);
      L.push(`- Holding period: entry ${t.position.entryDate}${t.position.entryPrice ? ` @ ${fmtUsd(t.position.entryPrice)}` : ""}; review date ${t.position.currentReviewDate} (original ${t.position.originalReviewDate}); ${days >= 0 ? `${days} days remaining` : `${-days} days past review date`}`);
    }
  }
  L.push("");
  L.push("## Rules that triggered in the period");
  for (const a of alerts.filter((x) => x.ruleId)) {
    const r = ws.rules.find((x) => x.id === a.ruleId);
    L.push(`- ${a.title}${r ? ` — \`${describeCondition(r.condition)}\`` : ""}: actual ${a.actual ?? "—"}${a.expected ? `, expected ${a.expected}` : ""}`);
  }
  if (!alerts.some((x) => x.ruleId)) L.push("- None.");
  L.push("");
  L.push("## Outstanding diligence questions");
  for (const q of questions) L.push(`- ${q}`);
  if (!questions.length) L.push("- None recorded.");
  L.push("");
  L.push("## Suggested review actions");
  if (weak.length) L.push(`- Revisit ${weak.map((v) => v.forecast.label).join(", ")}: decide whether to revise forecasts (logged) or document why the variance is temporary.`);
  if (alerts.some((a) => a.category.startsWith("holding_period"))) L.push("- Complete the holding-period review against the original exit criteria; extend only with documented reasoning.");
  if (catalysts.some((c) => c.status === "delayed")) L.push("- Assess whether delayed catalysts impair the thesis timeline.");
  L.push("- Analyst commentary: _edit before sharing._");
  L.push("");
  L.push(`_Sources: workspace observations (${synthetic ? "synthetic fixtures" : "SEC filings / analyst-entered"}), monitoring rules and evidence ledger. Equity Tracker does not provide investment advice or execute trades._`);
  return L.join("\n");
}

export function postmortemMarkdown(ws: WorkspaceData, thesisId: string, exitPrice?: number | null): string {
  const t = ws.theses.find((x) => x.id === thesisId);
  if (!t) return "";
  const forecasts = ws.forecasts.filter((f) => f.thesisId === t.id);
  const L: string[] = [];
  const p = t.position;
  L.push(`# Investment Postmortem — ${t.ticker}: ${t.baseline?.content.title ?? t.draft.title}`);
  L.push("");
  L.push(`Original thesis (baseline v1, ${t.baseline?.at ?? "—"}): ${t.baseline?.content.summary ?? ""}`);
  L.push("");
  L.push("## Forecasts vs outcomes");
  L.push("| Assumption | Original forecast | Actual (latest) | Forecast error | Outcome |");
  L.push("|---|---:|---:|---:|---|");
  for (const f of forecasts) {
    const v = assumptionView(ws, f, t.ticker);
    const err = forecastError(f.original, v.latest?.value ?? null);
    const outcome = v.latest ? (Math.abs((v.latest.value - f.original) * 10000) <= 100 ? "Correct (within 100 bps)" : v.latest.value > f.original ? "Incorrect — actual above" : "Incorrect — actual below") : "Unresolved";
    L.push(`| ${f.label} | ${fmtByUnit(f.original, f.unit, 2)} | ${v.latest ? fmtByUnit(v.latest.value, v.latest.unit, 2) : "—"} | ${err.absolute === null ? "—" : fmtBps(err.absolute * 10000)} | ${outcome} |`);
  }
  L.push("");
  L.push("## Catalysts");
  for (const c of ws.catalysts.filter((x) => x.thesisId === t.id)) L.push(`- ${c.name}: ${c.status.replace(/_/g, " ")} (event ${c.stages.eventOccurred ?? "—"}, impact ${c.stages.impactObserved ?? "—"})`);
  L.push("");
  L.push("## Holding period & return");
  if (p) {
    const exit = p.exit;
    const held = exit ? Math.round((Date.parse(exit.date) - Date.parse(p.entryDate)) / 86400000) : null;
    const px = exit?.price ?? exitPrice ?? null;
    L.push(`- Planned: ${p.horizonMonths} months (review ${p.originalReviewDate}); actual: ${held !== null ? `${held} days` : "position still open"}`);
    L.push(`- Entry ${fmtUsd(p.entryPrice)} → exit ${fmtUsd(px)}; price return ${p.entryPrice && px ? fmtPct(px / p.entryPrice - 1) : "—"} (total return requires dividend data)`);
    if (exit) L.push(`- Exit reasoning: ${exit.reasoning}`);
  }
  L.push("");
  L.push("## Process assessment");
  L.push("- Judge the reasoning by whether the forecasts and causal links held, not only by the return.");
  L.push("- Which assumptions were right for the wrong reasons? Which were unresolved because evidence was never obtainable?");
  L.push("- _Analyst retrospective: edit._");
  return L.join("\n");
}
