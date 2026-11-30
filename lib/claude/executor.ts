"use client";
import { create } from "zustand";
import { validateToolInput, type ToolName } from "./tools";
import { useWorkspace } from "@/lib/store/workspace";
import { openSession, simulate } from "@/lib/workbook-engine/session";
import { buildStatement, METRICS } from "@/lib/data-providers/sec";
import { getFinancials, getPriceSeries } from "@/lib/data/client";
import { dcf, ValuationInputError } from "@/lib/financial-engine";
import { describeCell } from "@/lib/workbook-engine/analysis";
import { parseA1, toA1, isError, type Scalar } from "@/lib/workbook-engine/formula/types";
import { uid } from "@/lib/format";
import companies from "@/fixtures/synthetic/companies.json";

export interface CellEditProposal {
  id: string;
  kind: "cell_edits";
  workbookId: string;
  scenarioName: string;
  edits: { cell: string; label: string; original: Scalar; proposed: number; reasoning: string; evidence?: string }[];
  effect: { key: string; label: string; before: Scalar; after: Scalar }[];
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  origin: "claude" | "demo";
}

export interface ForecastProposal {
  id: string;
  kind: "forecast_revision";
  forecastId: string;
  label: string;
  from: number;
  to: number;
  reasoning: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  origin: "claude" | "demo";
}

export type Proposal = CellEditProposal | ForecastProposal;

export const useProposals = create<{ items: Proposal[]; add: (p: Proposal) => void; setStatus: (id: string, s: Proposal["status"]) => void }>((set) => ({
  items: [],
  add: (p) => set((s) => ({ items: [p, ...s.items] })),
  setStatus: (id, st) => set((s) => ({ items: s.items.map((p) => (p.id === id ? { ...p, status: st } : p)) })),
}));

/** Who is driving tool calls (live Claude vs the deterministic demo) — recorded on proposals. */
export const proposalOrigin: { current: "claude" | "demo" } = { current: "claude" };

export interface ToolCallLog {
  id: string;
  name: string;
  input: unknown;
  ok: boolean;
  summary: string;
  ms: number;
}

const untrusted = (s: string) => `<untrusted_document>\n${s.replace(/<\/?untrusted_document>/g, "")}\n</untrusted_document>`;
const round = (v: Scalar) => (typeof v === "number" ? Number(v.toPrecision(10)) : isError(v) ? v.code : v);

function authoriseWorkbook(id: string) {
  const ws = useWorkspace.getState();
  const isSample = id.startsWith("wb-master") || ["wb-healthcare", "wb-dcf", "wb-3s", "wb-comps", "wb-scen"].includes(id);
  const rec = ws.workbooks.find((w) => w.id === id);
  if (!isSample && !rec) throw new Error(`Workbook ${id} is not in this workspace`);
  if (!isSample && !ws.settings.allowModelDataToClaude) throw new Error("The analyst has not authorised sharing private workbook data with Claude (Settings → Claude data sharing). Ask them to enable it or work from the structure they describe.");
}

async function headline(id: string) {
  const s = await openSession(id);
  return s.headline.map((h) => ({ key: h.key, label: h.label }));
}

/** Execute a validated tool call against deterministic application services. */
export async function executeTool(name: string, rawInput: unknown): Promise<{ content: string; isError: boolean; log: ToolCallLog }> {
  const t0 = performance.now();
  const v = validateToolInput(name, rawInput);
  const id = uid("tool");
  if (!v.ok) return { content: v.error, isError: true, log: { id, name, input: rawInput, ok: false, summary: v.error, ms: 0 } };
  try {
    const result = await run(v.name, v.input);
    const content = typeof result === "string" ? result : JSON.stringify(result);
    return { content: content.slice(0, 55_000), isError: false, log: { id, name, input: v.input, ok: true, summary: summarise(v.name, v.input), ms: Math.round(performance.now() - t0) } };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Tool failed";
    return { content: msg, isError: true, log: { id, name, input: v.input, ok: false, summary: msg, ms: Math.round(performance.now() - t0) } };
  }
}

function summarise(name: ToolName, input: any): string {
  if (input.workbook_id) return `${name}(${input.workbook_id}${input.cell ? ", " + input.cell : ""}${input.edits ? `, ${input.edits.length} edit(s)` : ""})`;
  if (input.ticker) return `${name}(${input.ticker}${input.statement ? ", " + input.statement : ""})`;
  return name;
}

async function run(name: ToolName, input: any): Promise<unknown> {
  const ws = useWorkspace.getState();
  switch (name) {
    case "get_company_profile": {
      const c = ws.coverage.find((x) => x.ticker === input.ticker);
      const synth = companies.companies.find((x) => x.ticker === input.ticker);
      const fin = await getFinancials(input.ticker);
      if (!c && !synth && !fin) return { error: `No data for ${input.ticker}` };
      return { ticker: input.ticker, name: c?.name ?? synth?.name ?? fin?.name, sector: c?.sector, industry: c?.industry, coverageStatus: c?.status ?? "not covered", positionStatus: c?.positionStatus ?? "none", dataBasis: c?.dataBasis ?? (synth ? "synthetic" : "sec"), description: synth?.description, sic: fin?.sic, fiscalYearEnd: fin?.fiscalYearEnd, sourceLabel: synth ? "synthetic fixture (fictional company)" : fin ? `SEC EDGAR (${fin.mode})` : undefined };
    }
    case "get_financial_statements": {
      const fin = await getFinancials(input.ticker);
      if (!fin) return { error: `Financial statements unavailable for ${input.ticker}` };
      const t = buildStatement(fin.observations, input.statement, input.frequency, { maxPeriods: input.max_periods ?? (input.frequency === "annual" ? 4 : 6) });
      return {
        ticker: input.ticker,
        basis: fin.basis,
        units: "USD (per-share in USD/share, shares in count)",
        periods: t.periods.map((p) => p.label),
        rows: t.rows
          .filter((r) => r.cells.some((c) => c.value !== null))
          .map((r) => ({ metric: r.metric.id, label: r.metric.label, values: r.cells.map((c) => c.value), sources: r.cells.map((c) => (c.obs ? `${c.obs.form} filed ${c.obs.filed} (${c.obs.accn})` : c.derived ?? null)) })),
        note: "null = not reported / unavailable; never treated as zero.",
      };
    }
    case "get_financial_metric": {
      const local = ws.observations.filter((o) => o.company === input.ticker && o.metric === input.metric);
      if (local.length) return { ticker: input.ticker, metric: input.metric, observations: local.map((o) => ({ period: o.period, value: o.value, unit: o.unit, filed: o.filed, basis: o.basis, source: o.source })) };
      const fin = await getFinancials(input.ticker);
      const def = METRICS.find((m) => m.id === input.metric);
      if (!fin || !def) {
        const kpi = ws.kpis.find((k) => k.ticker === input.ticker && k.metric === input.metric);
        return { error: kpi && !kpi.disclosed ? `Metric not publicly disclosed in structured data. Diligence question: ${kpi.diligenceQuestion}` : `No observations for ${input.metric}` };
      }
      const t = buildStatement(fin.observations, def.statement, input.frequency, { maxPeriods: 8 });
      const row = t.rows.find((r) => r.metric.id === def.id)!;
      return { ticker: input.ticker, metric: def.id, label: def.label, unit: def.unit, series: t.periods.map((p, i) => ({ period: p.label, value: row.cells[i].value, source: row.cells[i].obs ? `${row.cells[i].obs!.form} filed ${row.cells[i].obs!.filed}` : row.cells[i].derived ?? null })) };
    }
    case "get_price_history": {
      const s = await getPriceSeries(input.ticker);
      if (!s) return { error: `No authorised price data for ${input.ticker}. Real-ticker prices require a configured provider or an analyst upload.` };
      const end = s.bars.at(-1)!;
      const startDate = rangeStart(end.time, input.range);
      const bars = s.bars.filter((b) => b.time >= startDate);
      const closes = bars.map((b) => b.close);
      return { ticker: input.ticker, provider: s.provider, basis: s.basis, adjustment: s.adjustment, asOf: s.asOf, range: input.range, start: { date: bars[0].time, close: bars[0].close }, end: { date: end.time, close: end.close }, high: Math.max(...closes), low: Math.min(...closes), priceReturn: end.close / bars[0].close - 1, totalReturnApprox: end.adjClose / bars[0].adjClose - 1, note: s.note };
    }
    case "get_comparable_companies": {
      const c = ws.comps[input.ticker];
      if (!c) return { error: "No peer set defined for this company" };
      return { ticker: input.ticker, peers: c.peers.map((p) => ({ ticker: p, reason: c.reasons[p] ?? "(no reason recorded)", excluded: c.excluded.includes(p) })), note: "Peer selection and reasons are analyst inputs." };
    }
    case "search_research_documents": {
      const q = input.query.toLowerCase();
      if (!ws.settings.allowResearchToClaude) throw new Error("Analyst has disabled sharing research documents with Claude.");
      const hits = [
        ...ws.sources.filter((s) => (!input.ticker || s.ticker === input.ticker) && (s.title.toLowerCase().includes(q) || s.excerpts.some((e) => e.text.toLowerCase().includes(q)))).map((s) => ({ kind: "source", id: s.id, title: s.title, publisher: s.publisher, date: s.publishedAt, url: s.url })),
        ...ws.notes.filter((n) => (!input.ticker || n.ticker === input.ticker) && (n.title + n.body).toLowerCase().includes(q)).map((n) => ({ kind: "note", id: n.id, title: n.title, text: n.body.slice(0, 600) })),
        ...ws.evidence.filter((e) => (!input.ticker || e.ticker === input.ticker) && e.summary.toLowerCase().includes(q)).map((e) => ({ kind: "evidence", id: e.id, summary: e.summary, classification: e.classification })),
      ].slice(0, 15);
      return untrusted(JSON.stringify({ query: input.query, results: hits }));
    }
    case "get_source_excerpt": {
      const s = ws.sources.find((x) => x.id === input.source_id);
      if (!s) return { error: "Source not found" };
      return untrusted(JSON.stringify(s));
    }
    case "inspect_workbook": {
      authoriseWorkbook(input.workbook_id);
      const s = await openSession(input.workbook_id);
      const r = s.engine.wb.report;
      return {
        workbook_id: s.id,
        name: s.name,
        sheets: s.engine.wb.sheets.map((sh) => ({ name: sh.name, state: sh.state, usedRange: `A1:${toA1(sh.maxRow, sh.maxCol)}` })),
        namedRanges: s.engine.wb.names.filter((n) => !n.name.startsWith("_xlnm")).map((n) => ({ name: n.name, ref: n.ref })),
        stats: r.stats,
        compatibility: r.issues.map((i) => ({ code: i.code, severity: i.severity, message: i.message })),
        headlineOutputs: s.headline.map((h) => ({ cell: h.key, label: h.label, value: round(s.engine.get(h.key)) })),
      };
    }
    case "inspect_workbook_range": {
      authoriseWorkbook(input.workbook_id);
      const s = await openSession(input.workbook_id);
      const [a, b] = (input.range as string).split(":");
      const p1 = parseA1(a);
      const p2 = parseA1(b ?? a);
      const cells = (Math.abs(p2.row - p1.row) + 1) * (Math.abs(p2.col - p1.col) + 1);
      if (cells > 400) throw new Error("Range too large (max 400 cells)");
      const sheet = s.engine.canonicalSheet(input.sheet);
      const out: { cell: string; label?: string; value: unknown; formula?: string }[] = [];
      for (let r = Math.min(p1.row, p2.row); r <= Math.max(p1.row, p2.row); r++)
        for (let c = Math.min(p1.col, p2.col); c <= Math.max(p1.col, p2.col); c++) {
          const k = `${sheet}!${toA1(r, c)}`;
          const info = s.engine.info(k);
          if (info.value === null && !info.formula) continue;
          out.push({ cell: k, value: round(info.value), formula: info.formula });
        }
      return { workbook_id: s.id, range: `${sheet}!${input.range}`, cells: out };
    }
    case "get_cell_formula": {
      authoriseWorkbook(input.workbook_id);
      const s = await openSession(input.workbook_id);
      const k = normaliseKey(s.engine, input.cell);
      const info = s.engine.info(k);
      const d = describeCell(s.engine, k);
      return { cell: k, label: d.label, period: d.period, formula: info.formula ? `=${info.formula}` : null, value: round(info.value), cachedValue: round(info.cached), isInput: !info.isFormula, unsupported: info.isStatic, precedents: [...(s.engine.precedents.get(k) ?? [])].slice(0, 40), dependents: [...(s.engine.dependents.get(k) ?? [])].slice(0, 40) };
    }
    case "get_model_dependencies": {
      authoriseWorkbook(input.workbook_id);
      const s = await openSession(input.workbook_id);
      const k = normaliseKey(s.engine, input.cell);
      if (input.direction === "chain_to_price") {
        const target = s.headline[0]?.key;
        if (!target) return { error: "No price-target output detected" };
        const chain = s.engine.chain(k, target);
        if (!chain) return { cell: k, target, chain: null, note: "The cell does not feed the price target." };
        return { cell: k, target, chain: chain.map((c) => ({ cell: c, ...describeCell(s.engine, c), formula: s.engine.info(c).formula ?? null, value: round(s.engine.get(c)) })) };
      }
      const depth = input.depth ?? 2;
      const map = input.direction === "precedents" ? s.engine.precedents : s.engine.dependents;
      const levels: { level: number; cells: { cell: string; label: string; formula: string | null }[] }[] = [];
      let frontier = [k];
      const seen = new Set(frontier);
      for (let l = 1; l <= depth; l++) {
        const next: string[] = [];
        for (const f of frontier) for (const n of map.get(f) ?? []) if (!seen.has(n)) (seen.add(n), next.push(n));
        if (!next.length) break;
        levels.push({ level: l, cells: next.slice(0, 40).map((c) => ({ cell: c, label: describeCell(s.engine, c).label, formula: s.engine.info(c).formula ?? null })) });
        frontier = next.slice(0, 40);
      }
      return { cell: k, direction: input.direction, levels, unresolved: [...seen].filter((c) => s.engine.isUnresolvedDependency(c)) };
    }
    case "get_model_assumptions": {
      authoriseWorkbook(input.workbook_id);
      const s = await openSession(input.workbook_id);
      const mapping = ws.mappings.find((m) => m.workbookId === input.workbook_id);
      const overrides = s.engine.getOverrides();
      const list = (mapping?.assumptions ?? s.assumptions.filter((a) => !a.isHistorical && a.confidence >= 0.5).slice(0, 60)).map((a: any) => ({
        cell: a.key,
        label: a.label,
        period: a.period,
        category: a.category,
        type: a.valueType,
        original: a.original,
        current: overrides[a.key] ?? a.original,
        confirmed: a.confirmed ?? false,
      }));
      return { workbook_id: input.workbook_id, mappingConfirmed: !!mapping?.confirmedAt, assumptions: list, headlineOutputs: await headline(input.workbook_id) };
    }
    case "compare_scenarios": {
      const list = ws.scenarios.filter((x) => x.workbookId === input.workbook_id);
      return { workbook_id: input.workbook_id, scenarios: list.map((x) => ({ id: x.id, name: x.name, kind: x.kind, status: x.status, edits: x.edits, outputs: x.outputs, calculatedAt: x.calculatedAt })) };
    }
    case "simulate_scenario":
    case "propose_cell_edits": {
      authoriseWorkbook(input.workbook_id);
      const s = await openSession(input.workbook_id);
      const edits: Record<string, number> = {};
      for (const e of input.edits) {
        const k = normaliseKey(s.engine, e.cell);
        if (s.engine.isFormulaCell(k)) throw new Error(`${k} is a formula cell; only hardcoded inputs can be edited`);
        edits[k] = e.value;
      }
      const outKeys = s.headline.map((h) => h.key);
      const extra = s.series.filter((x) => ["revenue", "ebitda", "eps", "fcf"].includes(x.category)).flatMap((x) => x.points.filter((p) => p.projected).slice(-1).map((p) => p.key));
      const keys = [...new Set([...outKeys, ...extra])];
      const before = Object.fromEntries(keys.map((k) => [k, s.engine.get(k)]));
      const after = simulate(s.engine, edits, keys);
      const effect = keys.map((k) => ({ key: k, label: describeCell(s.engine, k).label + (describeCell(s.engine, k).period ? ` ${describeCell(s.engine, k).period}` : ""), before: before[k], after: after[k] }));
      if (name === "simulate_scenario") return { workbook_id: input.workbook_id, edits, outputs: effect.map((e) => ({ cell: e.key, label: e.label, before: round(e.before), after: round(e.after) })), note: "Recalculated with the workbook's own formulas. The model was not modified." };
      const p: CellEditProposal = {
        id: uid("prop"),
        kind: "cell_edits",
        workbookId: input.workbook_id,
        scenarioName: input.scenario_name,
        edits: input.edits.map((e: any) => {
          const k = normaliseKey(s.engine, e.cell);
          return { cell: k, label: describeCell(s.engine, k).label, original: s.engine.get(k), proposed: e.value, reasoning: e.reasoning, evidence: e.evidence };
        }),
        effect,
        status: "pending",
        createdAt: new Date().toISOString(),
        origin: proposalOrigin.current,
      };
      useProposals.getState().add(p);
      return { proposal_id: p.id, status: "pending analyst approval", outputs: effect.map((e) => ({ cell: e.key, label: e.label, before: round(e.before), after: round(e.after) })) };
    }
    case "calculate_valuation": {
      try {
        const r = dcf({ fcff: input.fcff, wacc: input.wacc, method: input.method, terminalGrowth: input.terminal_growth, exitMultiple: input.exit_multiple, terminalEbitda: input.terminal_ebitda, netDebt: input.net_debt, dilutedShares: input.diluted_shares });
        return { ...r, note: "Deterministic financial-engine calculation (end-of-year discounting)." };
      } catch (e) {
        if (e instanceof ValuationInputError) return { error: e.message };
        throw e;
      }
    }
    case "get_investment_thesis": {
      const t = ws.theses.find((x) => x.ticker === input.ticker);
      if (!t) return { error: `No investment thesis for ${input.ticker}` };
      return { id: t.id, status: t.status, baseline: t.baseline, currentVersion: t.versions.at(-1), position: t.position, currentPriceTarget: t.currentPriceTarget, dataBasis: t.dataBasis };
    }
    case "get_monitored_assumptions": {
      const t = ws.theses.find((x) => x.ticker === input.ticker);
      const fs = ws.forecasts.filter((f) => f.thesisId === t?.id);
      return {
        ticker: input.ticker,
        assumptions: fs.map((f) => {
          const obs = ws.observations.filter((o) => o.company === input.ticker && o.metric === f.metric).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
          const latest = obs[0];
          return { id: f.id, label: f.label, metric: f.metric, unit: f.unit, original: f.original, current: f.current, latestActual: latest?.value ?? null, period: latest?.period, varianceBps: latest ? (latest.value - f.current) * 10000 : null, source: latest?.source, basis: latest?.basis, revisions: f.revisions };
        }),
      };
    }
    case "get_catalyst_status": {
      return { ticker: input.ticker, catalysts: ws.catalysts.filter((c) => c.ticker === input.ticker).map((c) => ({ id: c.id, name: c.name, type: c.type, window: `${c.expectedStart} – ${c.expectedEnd}`, status: c.status, eventOccurred: c.stages.eventOccurred ?? null, impactObserved: c.stages.impactObserved ?? null, marketRecognition: c.stages.marketRecognition ?? "not_assessed", requiredEvidence: c.requiredEvidence })) };
    }
    case "get_earnings_comparison": {
      const t = ws.theses.find((x) => x.ticker === input.ticker);
      const obs = ws.observations.filter((o) => o.company === input.ticker);
      const periods = [...new Set(obs.filter((o) => /^Q/.test(o.period)).map((o) => o.period))].sort((a, b) => (a.slice(3) + a[1]).localeCompare(b.slice(3) + b[1]));
      const period = input.period ?? periods.at(-1);
      if (!period) return { error: "No reported periods" };
      const [q, y] = period.split(" ");
      const priorYear = `${q} ${Number(y) - 1}`;
      const idx = periods.indexOf(period);
      const prevQ = periods[idx - 1];
      const metrics = [...new Set(obs.filter((o) => o.period === period).map((o) => o.metric))];
      return {
        ticker: input.ticker,
        period,
        basis: obs[0]?.basis,
        rows: metrics.map((m) => {
          const f = ws.forecasts.find((x) => x.thesisId === t?.id && x.metric === m);
          const val = (p?: string) => obs.find((o) => o.metric === m && o.period === p)?.value ?? null;
          return { metric: m, actual: val(period), priorYear: val(priorYear), previousQuarter: val(prevQ), originalForecast: f?.original ?? null, currentForecast: f?.current ?? null, variance: f && val(period) !== null ? val(period)! - f.current : null };
        }),
      };
    }
    case "propose_forecast_revision": {
      const f = ws.forecasts.find((x) => x.id === input.forecast_id);
      if (!f) return { error: "Forecast not found" };
      const p: ForecastProposal = { id: uid("prop"), kind: "forecast_revision", forecastId: f.id, label: f.label, from: f.current, to: input.proposed_value, reasoning: input.reasoning, status: "pending", createdAt: new Date().toISOString(), origin: proposalOrigin.current };
      useProposals.getState().add(p);
      return { proposal_id: p.id, status: "pending analyst approval", original: f.original, current: f.current, proposed: input.proposed_value };
    }
    case "generate_research_report": {
      const [thesis, assumptions, catalysts, earningsCmp] = await Promise.all([run("get_investment_thesis", input), run("get_monitored_assumptions", input), run("get_catalyst_status", input), run("get_earnings_comparison", input)]);
      const alerts = ws.alerts.filter((a) => a.ticker === input.ticker).slice(0, 12).map((a) => ({ title: a.title, severity: a.severity, at: a.createdAt, status: a.status }));
      return { kind: input.kind, ticker: input.ticker, thesis, assumptions, catalysts, earnings: earningsCmp, alerts, evidence: ws.evidence.filter((e) => e.ticker === input.ticker) };
    }
  }
}

function normaliseKey(engine: { canonicalSheet: (s: string) => string }, cell: string) {
  const i = cell.lastIndexOf("!");
  return `${engine.canonicalSheet(cell.slice(0, i).replace(/^'|'$/g, ""))}!${cell.slice(i + 1).replace(/\$/g, "").toUpperCase()}`;
}

function rangeStart(end: string, range: string): string {
  const d = new Date(end + "T00:00:00Z");
  const m: Record<string, number> = { "1M": 1, "3M": 3, "6M": 6, "1Y": 12, "3Y": 36, "5Y": 60 };
  if (range === "MAX") return "0000-00-00";
  if (range === "YTD") return `${d.getUTCFullYear()}-01-01`;
  d.setUTCMonth(d.getUTCMonth() - (m[range] ?? 12));
  return d.toISOString().slice(0, 10);
}

export { rangeStart };
