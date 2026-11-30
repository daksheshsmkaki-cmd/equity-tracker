/**
 * Scheduled disclosure monitor (server-side). Runs from:
 *   - /api/cron/monitor (Vercel Cron or Supabase pg_cron → HTTP, protected by CRON_SECRET)
 *   - `npm run worker:monitor` (any scheduler / container)
 * Steps: active coverage → SEC submissions → unseen 10-K/10-Q/8-K → XBRL observations → rules → deduplicated alerts → sync record.
 * Idempotent: accessions already processed are skipped; alert dedupe keys prevent duplicates; a lease prevents overlapping runs.
 */
import fs from "node:fs";
import path from "node:path";
import { companyFactsUrl, normalizeCompanyFacts, recentFilings, secFetchJson, submissionsUrl, type CompanyFacts, type FilingRef, type Submissions } from "@/lib/data-providers/sec";
import { runMonitoring } from "@/lib/monitoring";
import type { Alert, MetricObservation, SyncRecord, WorkspaceData } from "@/lib/store/types";

export interface MonitorState {
  workspace: WorkspaceData;
  seenAccessions: Record<string, string[]>; // ticker -> accessions
  lease?: { holder: string; until: string };
}

export interface MonitorStore {
  load(): Promise<MonitorState>;
  save(s: MonitorState): Promise<void>;
}

/** Pure: filings not seen before, oldest first. */
export function diffNewFilings(filings: FilingRef[], seen: string[], forms = ["10-K", "10-Q", "8-K"]): FilingRef[] {
  const s = new Set(seen);
  return filings.filter((f) => forms.includes(f.form) && !s.has(f.accn)).sort((a, b) => a.filed.localeCompare(b.filed));
}

/** Pure: quarterly observations (revenue, derived ratios, EPS) contributed by one accession. */
export function observationsFromFacts(facts: CompanyFacts, ticker: string, accn: string): MetricObservation[] {
  const obs = normalizeCompanyFacts(facts).filter((o) => o.accn === accn && o.periodType === "Q");
  const by = (m: string) => obs.filter((o) => o.metric === m);
  const out: MetricObservation[] = [];
  for (const rev of by("revenue")) {
    const label = `Q${Math.ceil((new Date(rev.end + "T00:00:00Z").getUTCMonth() + 1) / 3)} ${rev.end.slice(0, 4)}`;
    const push = (metric: string, value: number, unit: string, basis: MetricObservation["basis"]) =>
      out.push({ company: ticker, metric, period: label, periodEnd: rev.end, value, unit, filed: rev.filed, source: rev.sourceUrl, basis, verification: "verified" });
    push("revenue", rev.value, "USD", "reported");
    const same = (m: string) => by(m).find((o) => o.end === rev.end && o.start === rev.start);
    const pt = same("pretax_income");
    const ie = same("interest_expense");
    const da = same("d_and_a");
    const lab = same("labor_expense");
    const eps = same("eps_diluted");
    if (pt && ie && da) push("ebitda_margin_derived", (pt.value + ie.value + da.value) / rev.value, "%", "derived");
    if (lab) push("labor_pct_revenue", lab.value / rev.value, "%", "derived");
    if (eps) push("eps_diluted", eps.value, "USD/share", "reported");
    // prior-year quarter from earlier filings → YoY growth
    const prior = normalizeCompanyFacts(facts).filter((o) => o.metric === "revenue" && o.periodType === "Q" && Math.abs(Date.parse(o.end) - (Date.parse(rev.end) - 365 * 86400000)) < 20 * 86400000).sort((a, b) => a.filed.localeCompare(b.filed))[0];
    if (prior) push("revenue_growth_yoy", rev.value / prior.value - 1, "%", "derived");
  }
  return out;
}

export interface RunResult {
  sync: SyncRecord;
  alerts: Alert[];
  newFilings: { ticker: string; form: string; accn: string; filed: string }[];
}

export async function runDisclosureMonitor(store: MonitorStore, opts: { asOf?: string; fetchImpl?: typeof fetch; holder?: string } = {}): Promise<RunResult> {
  const asOf = opts.asOf ?? new Date().toISOString().slice(0, 10);
  const state = await store.load();
  const now = new Date();
  if (state.lease && state.lease.until > now.toISOString() && state.lease.holder !== opts.holder) {
    return { sync: { id: `skip-${now.getTime()}`, at: now.toISOString(), kind: "scheduled", status: "partial", details: ["Skipped: another monitoring run holds the lease"], newDisclosures: 0, alertsCreated: 0 }, alerts: [], newFilings: [] };
  }
  state.lease = { holder: opts.holder ?? "worker", until: new Date(now.getTime() + 10 * 60000).toISOString() };
  await store.save(state);
  const details: string[] = [];
  const newFilings: RunResult["newFilings"] = [];
  const failures: string[] = [];
  const ws = state.workspace;
  for (const c of ws.coverage.filter((x) => x.cik && !["archived", "exited"].includes(x.status))) {
    try {
      const sub = await secFetchJson<Submissions>(submissionsUrl(c.cik!), { fetchImpl: opts.fetchImpl, ttlMs: 0 });
      const seen = state.seenAccessions[c.ticker] ?? [];
      const fresh = diffNewFilings(recentFilings(sub), seen).filter((f) => f.filed <= asOf);
      if (!seen.length) {
        // first run: baseline the history without alerting on old filings
        state.seenAccessions[c.ticker] = recentFilings(sub).map((f) => f.accn);
        details.push(`${c.ticker}: baseline of ${state.seenAccessions[c.ticker].length} filings recorded`);
        continue;
      }
      if (!fresh.length) continue;
      let facts: CompanyFacts | null = null;
      for (const f of fresh) {
        newFilings.push({ ticker: c.ticker, form: f.form, accn: f.accn, filed: f.filed });
        ws.alerts.unshift({ id: `disc-${f.accn}`, dedupeKey: `disclosure|${f.accn}`, ticker: c.ticker, severity: f.form === "8-K" ? "low" : "info", category: f.form === "8-K" ? "disclosure" : "earnings", title: `New ${f.form} filed ${f.filed}`, explanation: `${c.name} filed a ${f.form} (period ${f.reportDate}).`, source: f.url, suggestedAction: "Review the filing; observations are extracted automatically for 10-K/10-Q.", createdAt: asOf, status: "unread", delivery: [{ channel: "in_app", status: "delivered", at: asOf }] });
        if (f.form === "10-Q" || f.form === "10-K") {
          facts ??= await secFetchJson<CompanyFacts>(companyFactsUrl(c.cik!), { fetchImpl: opts.fetchImpl, ttlMs: 0 });
          const obs = observationsFromFacts(facts, c.ticker, f.accn);
          const known = new Set(ws.observations.map((o) => `${o.company}|${o.metric}|${o.period}|${o.filed}`));
          ws.observations.push(...obs.filter((o) => !known.has(`${o.company}|${o.metric}|${o.period}|${o.filed}`)));
          details.push(`${c.ticker}: ${f.form} ${f.accn} → ${obs.length} observations`);
        }
        state.seenAccessions[c.ticker] = [...(state.seenAccessions[c.ticker] ?? []), f.accn];
      }
    } catch (e) {
      failures.push(`${c.ticker}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const res = runMonitoring(ws, asOf, {});
  const dedupe = new Set(ws.alerts.map((a) => a.dedupeKey));
  const created = res.alerts.filter((a) => !dedupe.has(a.dedupeKey));
  ws.alerts.unshift(...created);
  for (const f of failures)
    ws.alerts.unshift({ id: `syncfail-${asOf}-${f.slice(0, 8)}`, dedupeKey: `syncfail|${asOf}|${f}`, ticker: f.split(":")[0], severity: "medium", category: "sync_failure", title: "Data synchronization failure", explanation: f, suggestedAction: "Check SEC availability / SEC_USER_AGENT; the next scheduled run retries automatically.", createdAt: asOf, status: "unread" });
  const sync: SyncRecord = { id: `sync-${now.getTime()}`, at: now.toISOString(), kind: "scheduled", status: failures.length ? (newFilings.length ? "partial" : "failed") : "success", details: [...res.details, ...details, ...failures.map((f) => `FAILED ${f}`)], newDisclosures: newFilings.length, alertsCreated: created.length + newFilings.length };
  ws.syncs.unshift(sync);
  ws.syncs = ws.syncs.slice(0, 200);
  state.lease = undefined;
  await store.save(state);
  return { sync, alerts: created, newFilings };
}

/** JSON-file store for local / container deployments (Supabase store: see lib/persistence + docs/MONITORING.md). */
export class FileStore implements MonitorStore {
  constructor(private file = path.join(process.cwd(), ".data/monitor-state.json"), private seed?: () => WorkspaceData) {}
  async load(): Promise<MonitorState> {
    if (fs.existsSync(this.file)) return JSON.parse(fs.readFileSync(this.file, "utf8"));
    if (!this.seed) throw new Error("No monitor state and no seed provided");
    return { workspace: this.seed(), seenAccessions: {} };
  }
  async save(s: MonitorState) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(s));
    fs.renameSync(tmp, this.file);
  }
}
