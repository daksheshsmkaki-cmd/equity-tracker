"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { seedWorkspace } from "./seed";
import type { Alert, Catalyst, CoverageRecord, EvidenceItem, Forecast, Note, ScenarioRecord, SourceDoc, Thesis, ThesisContent, WorkbookMapping, WorkbookRecord, WorkspaceData } from "./types";
import type { Rule } from "@/lib/rule-engine";
import { runMonitoring } from "@/lib/monitoring";
import { today, uid } from "@/lib/format";
import earnings from "@/fixtures/synthetic/earnings_events.json";
import companies from "@/fixtures/synthetic/companies.json";

interface Actions {
  reset: () => void;
  setTheme: (t: "dark" | "light") => void;
  setSetting: <K extends keyof WorkspaceData["settings"]>(k: K, v: WorkspaceData["settings"][K]) => void;
  addCoverage: (c: CoverageRecord) => void;
  updateCoverage: (ticker: string, patch: Partial<CoverageRecord>) => void;
  removeCoverage: (ticker: string) => void;
  upsertThesis: (t: Thesis) => void;
  approveThesis: (id: string) => void;
  reviseThesis: (id: string, content: ThesisContent, reason: string, priceTarget: number | null) => void;
  extendHolding: (id: string, to: string, reason: string) => void;
  exitPosition: (id: string, date: string, price: number | null, reasoning: string) => void;
  upsertForecast: (f: Forecast) => void;
  reviseForecast: (id: string, to: number, reason: string, source: "analyst" | "claude_suggestion") => void;
  upsertRule: (r: Rule) => void;
  removeRule: (id: string) => void;
  setAlertStatus: (id: string, status: Alert["status"], snoozedUntil?: string) => void;
  markAllRead: () => void;
  upsertCatalyst: (c: Catalyst) => void;
  setCatalystStatus: (id: string, status: Catalyst["status"], note: string) => void;
  addNote: (n: Omit<Note, "id" | "createdAt">) => void;
  updateNote: (id: string, patch: Partial<Note>) => void;
  removeNote: (id: string) => void;
  addSource: (s: SourceDoc) => void;
  addEvidence: (e: Omit<EvidenceItem, "id" | "createdAt">) => void;
  addObservation: (o: WorkspaceData["observations"][number]) => void;
  addKpi: (k: WorkspaceData["kpis"][number]) => void;
  registerWorkbook: (w: WorkbookRecord) => void;
  removeWorkbook: (id: string) => void;
  setMapping: (m: WorkbookMapping) => void;
  saveScenario: (s: ScenarioRecord) => void;
  removeScenario: (id: string) => void;
  setManualPrice: (ticker: string, price: number, asOf: string, source: string) => void;
  setComps: (ticker: string, v: WorkspaceData["comps"][string]) => void;
  sync: (asOf?: string) => { created: number; details: string[] };
  addReview: (ticker: string, markdown: string) => void;
  addPostmortem: (thesisId: string, body: string) => void;
}

export type WorkspaceStore = WorkspaceData & Actions & { hydrated: boolean };

function syntheticQuotes(): Record<string, { value: number; timestamp: string; source: string }> {
  // Latest synthetic close for fictional tickers (clearly synthetic; never used for real tickers)
  return Object.fromEntries(
    companies.companies.filter((c) => !c.benchmark).map((c) => [c.ticker, { value: c.lastClose, timestamp: c.lastCloseDate, source: "synthetic price fixture" }]),
  );
}

export const useWorkspace = create<WorkspaceStore>()(
  persist(
    (set, get) => ({
      ...seedWorkspace(),
      hydrated: false,
      reset: () => {
        const fresh = seedWorkspace();
        set({ ...fresh });
        get().sync();
      },
      setTheme: (t) => set((s) => ({ settings: { ...s.settings, theme: t } })),
      setSetting: (k, v) => set((s) => ({ settings: { ...s.settings, [k]: v } })),
      addCoverage: (c) => set((s) => (s.coverage.some((x) => x.ticker === c.ticker) ? s : { coverage: [...s.coverage, c] })),
      updateCoverage: (ticker, patch) => set((s) => ({ coverage: s.coverage.map((c) => (c.ticker === ticker ? { ...c, ...patch } : c)) })),
      removeCoverage: (ticker) => set((s) => ({ coverage: s.coverage.filter((c) => c.ticker !== ticker) })),
      upsertThesis: (t) => set((s) => ({ theses: s.theses.some((x) => x.id === t.id) ? s.theses.map((x) => (x.id === t.id ? t : x)) : [...s.theses, t] })),
      approveThesis: (id) =>
        set((s) => ({
          theses: s.theses.map((t) => {
            if (t.id !== id || t.baseline) return t;
            const v = { version: 1, at: today(), reason: "Initial approval", content: structuredClone(t.draft), currentPriceTarget: t.draft.initialPriceTarget };
            return { ...t, status: "approved", baseline: v, versions: [v], currentPriceTarget: t.draft.initialPriceTarget };
          }),
        })),
      reviseThesis: (id, content, reason, priceTarget) =>
        set((s) => ({
          theses: s.theses.map((t) => {
            if (t.id !== id) return t;
            const v = { version: t.versions.length + 1, at: today(), reason, content: structuredClone(content), currentPriceTarget: priceTarget };
            // baseline is never touched
            return { ...t, versions: [...t.versions, v], draft: content, currentPriceTarget: priceTarget };
          }),
        })),
      extendHolding: (id, to, reason) =>
        set((s) => ({
          theses: s.theses.map((t) =>
            t.id === id && t.position ? { ...t, position: { ...t.position, currentReviewDate: to, extensions: [...t.position.extensions, { at: today(), from: t.position.currentReviewDate, to, reason }] } } : t,
          ),
        })),
      exitPosition: (id, date, price, reasoning) =>
        set((s) => ({
          theses: s.theses.map((t) => (t.id === id && t.position ? { ...t, status: "closed", position: { ...t.position, exit: { date, price, reasoning } } } : t)),
          coverage: s.coverage.map((c) => (c.ticker === s.theses.find((t) => t.id === id)?.ticker ? { ...c, status: "exited", positionStatus: "exited" } : c)),
        })),
      upsertForecast: (f) => set((s) => ({ forecasts: s.forecasts.some((x) => x.id === f.id) ? s.forecasts.map((x) => (x.id === f.id ? f : x)) : [...s.forecasts, f] })),
      reviseForecast: (id, to, reason, source) =>
        set((s) => ({
          forecasts: s.forecasts.map((f) => (f.id === id ? { ...f, current: to, revisions: [...f.revisions, { at: today(), from: f.current, to, reason, source, approved: true }] } : f)),
        })),
      upsertRule: (r) => set((s) => ({ rules: s.rules.some((x) => x.id === r.id) ? s.rules.map((x) => (x.id === r.id ? r : x)) : [...s.rules, r] })),
      removeRule: (id) => set((s) => ({ rules: s.rules.filter((r) => r.id !== id) })),
      setAlertStatus: (id, status, snoozedUntil) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, status, snoozedUntil } : a)) })),
      markAllRead: () => set((s) => ({ alerts: s.alerts.map((a) => (a.status === "unread" ? { ...a, status: "read" } : a)) })),
      upsertCatalyst: (c) => set((s) => ({ catalysts: s.catalysts.some((x) => x.id === c.id) ? s.catalysts.map((x) => (x.id === c.id ? c : x)) : [...s.catalysts, c] })),
      setCatalystStatus: (id, status, note) =>
        set((s) => ({
          catalysts: s.catalysts.map((c) => {
            if (c.id !== id) return c;
            const stages = { ...c.stages };
            if (status === "event_occurred" && !stages.eventOccurred) stages.eventOccurred = today();
            if (status === "impact_observed") {
              stages.eventOccurred ??= today();
              stages.impactObserved ??= today();
            }
            if (status === "market_review") stages.marketRecognition = "under_review";
            return { ...c, status, stages, history: [...c.history, { at: today(), status, note }] };
          }),
        })),
      addNote: (n) => set((s) => ({ notes: [{ ...n, id: uid("note"), createdAt: today() }, ...s.notes] })),
      updateNote: (id, patch) => set((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)) })),
      removeNote: (id) => set((s) => ({ notes: s.notes.filter((n) => n.id !== id) })),
      addSource: (src) => set((s) => ({ sources: [src, ...s.sources] })),
      addEvidence: (e) => set((s) => ({ evidence: [{ ...e, id: uid("ev"), createdAt: today() }, ...s.evidence] })),
      addObservation: (o) => set((s) => ({ observations: [...s.observations, o] })),
      addKpi: (k) => set((s) => ({ kpis: [...s.kpis, k] })),
      registerWorkbook: (w) => set((s) => ({ workbooks: s.workbooks.some((x) => x.id === w.id) ? s.workbooks.map((x) => (x.id === w.id ? { ...x, ...w } : x)) : [w, ...s.workbooks] })),
      removeWorkbook: (id) => set((s) => ({ workbooks: s.workbooks.filter((w) => w.id !== id), scenarios: s.scenarios.filter((x) => x.workbookId !== id), mappings: s.mappings.filter((m) => m.workbookId !== id) })),
      setMapping: (m) => set((s) => ({ mappings: [...s.mappings.filter((x) => x.workbookId !== m.workbookId), m] })),
      saveScenario: (sc) => set((s) => ({ scenarios: s.scenarios.some((x) => x.id === sc.id) ? s.scenarios.map((x) => (x.id === sc.id ? sc : x)) : [...s.scenarios, sc] })),
      removeScenario: (id) => set((s) => ({ scenarios: s.scenarios.filter((x) => x.id !== id) })),
      setManualPrice: (ticker, price, asOf, source) => set((s) => ({ manualPrices: { ...s.manualPrices, [ticker]: { price, asOf, source } } })),
      setComps: (ticker, v) => set((s) => ({ comps: { ...s.comps, [ticker]: v } })),
      sync: (asOf = today()) => {
        const s = get();
        const res = runMonitoring(s, asOf, syntheticQuotes(), earnings.events as any);
        set({
          alerts: [...res.alerts, ...s.alerts],
          syncs: [{ id: uid("sync"), at: new Date().toISOString(), kind: "demo_local" as const, status: "success" as const, details: res.details, newDisclosures: res.alerts.filter((a) => a.category === "earnings").length, alertsCreated: res.alerts.length }, ...s.syncs].slice(0, 50),
        });
        return { created: res.alerts.length, details: res.details };
      },
      addReview: (ticker, markdown) => set((s) => ({ reviews: [{ id: uid("rev"), ticker, createdAt: today(), markdown }, ...s.reviews] })),
      addPostmortem: (thesisId, body) => set((s) => ({ postmortems: [{ id: uid("pm"), thesisId, createdAt: today(), body }, ...s.postmortems] })),
    }),
    {
      name: "equity-tracker-demo-v1",
      storage: createJSONStorage(() => {
        try {
          if (typeof localStorage !== "undefined" && typeof localStorage.setItem === "function") return localStorage;
          throw new Error("no storage");
        } catch {
          return { getItem: () => null, setItem: () => {}, removeItem: () => {} } as unknown as Storage;
        }
      }),
      partialize: (s) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { hydrated, ...rest } = s;
        return Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== "function")) as unknown as WorkspaceStore;
      },
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        setTimeout(() => useWorkspace.setState({ hydrated: true }), 0);
      },
    },
  ),
);
