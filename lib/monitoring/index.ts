import { evaluateRule, type ForecastRef, type Observation, type Rule } from "@/lib/rule-engine";
import type { Alert, AlertCategory, Catalyst, WorkspaceData } from "@/lib/store/types";
import { fmtPct } from "@/lib/format";

/**
 * Monitoring pass shared by the browser demo ("Sync" button) and the scheduled server worker.
 * Pure: returns new, deduplicated alerts without mutating input.
 */

const ACTION_TEXT: Record<Rule["action"], { category: AlertCategory; action: string }> = {
  thesis_review: { category: "assumption_breach", action: "Review the investment thesis and document whether the pillar still holds." },
  model_review: { category: "valuation_review", action: "Review linked model assumptions; propose a forecast revision for approval." },
  mark_achieved: { category: "target_achieved", action: "Confirm the target was achieved and mark the assumption accordingly." },
  verify_catalyst: { category: "verification_required", action: "Verify the catalyst with a primary source and attach evidence." },
  investment_review: { category: "price_target", action: "Price target reached on fresh data: schedule an investment review (no trade is executed)." },
  exit_review: { category: "holding_period_near", action: "Prepare an exit / extension review against the original holding-period criteria." },
  valuation_review: { category: "valuation_review", action: "Re-run valuation with updated inputs." },
};

export interface PriceQuote {
  value: number;
  timestamp: string;
  source: string;
}

export interface MonitoringResult {
  alerts: Alert[];
  evaluated: number;
  unknown: number;
  details: string[];
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function runMonitoring(data: WorkspaceData, asOf: string, prices: Record<string, PriceQuote> = {}, events: { id: string; company: string; title: string; filed: string; period: string; guidance?: unknown }[] = []): MonitoringResult {
  const existing = new Set(data.alerts.map((a) => a.dedupeKey));
  const out: Alert[] = [];
  const details: string[] = [];
  let unknown = 0;
  const push = (a: Omit<Alert, "id" | "createdAt" | "status" | "delivery">) => {
    if (existing.has(a.dedupeKey)) return;
    existing.add(a.dedupeKey);
    out.push({ ...a, id: `al_${out.length}_${Date.parse(asOf).toString(36)}_${Math.abs(hash(a.dedupeKey)).toString(36)}`, createdAt: asOf, status: "unread", delivery: [{ channel: "in_app", status: "delivered", at: asOf }] });
  };

  for (const rule of data.rules.filter((r) => r.enabled)) {
    const thesis = data.theses.find((t) => t.id === rule.thesisId);
    const obs: Observation[] = data.observations
      .filter((o) => o.company === rule.companyId)
      .map((o) => ({ metric: o.metric, period: o.period, periodEnd: o.periodEnd, value: o.value, unit: o.unit, source: o.source, filed: o.filed, basis: o.basis === "synthetic" ? "manual" : (o.basis as Observation["basis"]) }));
    const forecasts: ForecastRef[] = data.forecasts.filter((f) => !rule.thesisId || f.thesisId === rule.thesisId).map((f) => ({ metric: f.metric, original: f.original, current: f.current, minimum: f.minimum, unit: f.unit }));
    const quote = prices[rule.companyId] ?? (data.manualPrices[rule.companyId] ? { value: data.manualPrices[rule.companyId].price, timestamp: data.manualPrices[rule.companyId].asOf, source: data.manualPrices[rule.companyId].source } : undefined);
    const catalystDates = Object.fromEntries(data.catalysts.filter((c) => c.ticker === rule.companyId).map((c) => [c.id, c.expectedEnd]));
    const ev = evaluateRule(rule, {
      asOf,
      observations: obs,
      forecasts,
      dates: { holding_period_end: thesis?.position?.currentReviewDate, review_date: thesis?.position?.currentReviewDate, catalysts: catalystDates },
      price: quote && thesis?.currentPriceTarget ? { value: quote.value, timestamp: quote.timestamp, target: thesis.currentPriceTarget } : null,
    });
    if (ev.result === "unknown") {
      unknown++;
      details.push(`${rule.name}: UNKNOWN — ${ev.evidence.map((e) => e.note).filter(Boolean).join("; ") || "insufficient data"}`);
      continue;
    }
    if (ev.result !== true) continue;
    const meta = ACTION_TEXT[rule.action];
    const first = ev.evidence[0] ?? {};
    let category = meta.category;
    if (rule.condition.kind === "date") category = rule.condition.op === "passed" ? "holding_period_expired" : "holding_period_near";
    push({
      dedupeKey: ev.dedupeKey,
      ticker: rule.companyId,
      severity: rule.severity,
      category,
      title: rule.name,
      explanation: ev.evidence.map((e) => [e.condition, e.note].filter(Boolean).join(" — ")).join(" | "),
      expected: first.expected,
      actual: first.actual,
      period: first.period,
      source: first.source,
      assumptionId: rule.assumptionId,
      ruleId: rule.id,
      thesisId: rule.thesisId,
      suggestedAction: meta.action,
    });
  }

  // Catalyst deadlines
  for (const c of data.catalysts) {
    if ((c.status === "pending" || c.status === "in_progress" || c.status === "identified") && asOf > c.expectedEnd) {
      push({
        dedupeKey: `catalyst-delayed|${c.id}|${c.expectedEnd}`,
        ticker: c.ticker,
        severity: "medium",
        category: "catalyst_delayed",
        title: `Catalyst past expected window: ${c.name}`,
        explanation: `Expected ${c.expectedStart} – ${c.expectedEnd}; no evidence of the event has been recorded.`,
        expected: `By ${c.expectedEnd}`,
        actual: `Status: ${c.status}`,
        thesisId: c.thesisId,
        suggestedAction: "Verify status with a primary source, then mark delayed / occurred / invalidated.",
      });
    }
    if (c.status === "delayed")
      push({
        dedupeKey: `catalyst-status-delayed|${c.id}`,
        ticker: c.ticker,
        severity: "medium",
        category: "catalyst_delayed",
        title: `Catalyst delayed: ${c.name}`,
        explanation: c.description ?? "Marked delayed by the analyst.",
        thesisId: c.thesisId,
        suggestedAction: "Assess whether the delay impairs the thesis; consider extending the review date with documented reasoning.",
      });
  }

  // Holding periods (independent of configured rules)
  for (const t of data.theses) {
    const p = t.position;
    if (!p || p.exit) continue;
    const remaining = daysBetween(asOf, p.currentReviewDate);
    if (remaining < 0)
      push({ dedupeKey: `hp-expired|${t.id}|${p.currentReviewDate}`, ticker: t.ticker, severity: "high", category: "holding_period_expired", title: "Holding period expired", explanation: `Review date ${p.currentReviewDate} passed ${-remaining} days ago.`, thesisId: t.id, suggestedAction: "Complete an exit review or document an extension. No trade is executed by Equity Tracker." });
    else if (remaining <= 30)
      push({ dedupeKey: `hp-30|${t.id}|${p.currentReviewDate}`, ticker: t.ticker, severity: "medium", category: "holding_period_near", title: `Holding period ends in ${remaining} days`, explanation: `Original review date ${p.originalReviewDate}; current review date ${p.currentReviewDate}.`, expected: p.currentReviewDate, thesisId: t.id, suggestedAction: "Prepare the holdings review: thesis progress, catalysts, valuation and exit criteria." });
  }

  // New disclosures / earnings events
  for (const e of events) {
    if (e.filed > asOf) continue;
    if (daysBetween(e.filed, asOf) > 120) continue;
    push({ dedupeKey: `earnings|${e.id}`, ticker: e.company, severity: "info", category: "earnings", title: e.title, explanation: `${e.period} results available (filed ${e.filed}).`, period: e.period, suggestedAction: "Open the earnings review to compare actuals with forecasts." });
    if (e.guidance) {
      const g = e.guidance as { previous: { low: number; high: number }; current: { low: number; high: number }; note?: string };
      push({ dedupeKey: `guidance|${e.id}`, ticker: e.company, severity: "medium", category: "guidance_change", title: "Guidance changed", explanation: `${g.note ?? "Guidance revised"}: ${fmtPct(g.previous.low)}–${fmtPct(g.previous.high)} → ${fmtPct(g.current.low)}–${fmtPct(g.current.high)}.`, expected: `${fmtPct(g.previous.low)}–${fmtPct(g.previous.high)}`, actual: `${fmtPct(g.current.low)}–${fmtPct(g.current.high)}`, period: e.period, suggestedAction: "Identify affected assumptions and propose forecast revisions." });
    }
  }
  details.unshift(`Evaluated ${data.rules.filter((r) => r.enabled).length} rules as of ${asOf}; ${out.length} new alert(s); ${unknown} unknown.`);
  return { alerts: out, evaluated: data.rules.length, unknown, details };
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}

export function catalystStageLabel(c: Catalyst): string {
  const s: string[] = [];
  s.push(c.stages.eventOccurred ? `Event ✓ ${c.stages.eventOccurred}` : "Event —");
  s.push(c.stages.impactObserved ? `Impact ✓ ${c.stages.impactObserved}` : "Impact —");
  s.push(`Market: ${c.stages.marketRecognition?.replace("_", " ") ?? "not assessed"}`);
  return s.join(" · ");
}
