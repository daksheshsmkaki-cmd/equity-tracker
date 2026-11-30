"use client";
import type { ReactNode } from "react";
import { create } from "zustand";

/** Ephemeral UI context: what the analyst is looking at. Feeds the contextual Claude panel and inspector. */
export interface AnalystContext {
  page: string;
  ticker?: string;
  workbookId?: string;
  workbookName?: string;
  selectedCell?: string;
  scenarioId?: string;
  thesisId?: string;
  statement?: string;
  period?: string;
  extra?: Record<string, unknown>;
}

interface ContextStore {
  ctx: AnalystContext;
  setCtx: (c: Partial<AnalystContext>, replace?: boolean) => void;
  rightOpen: boolean;
  rightTab: "claude" | "inspector";
  setRight: (open: boolean, tab?: "claude" | "inspector") => void;
  inspector: { title: string; body: ReactNode } | null;
  setInspector: (i: { title: string; body: ReactNode } | null) => void;
  navCollapsed: boolean;
  toggleNav: () => void;
  paletteOpen: boolean;
  setPalette: (o: boolean) => void;
  claudePrompt: string | null;
  askClaude: (prompt: string) => void;
  consumePrompt: () => string | null;
}

export const useAnalystContext = create<ContextStore>((set, get) => ({
  ctx: { page: "overview" },
  setCtx: (c, replace) => set((s) => ({ ctx: replace ? { page: c.page ?? s.ctx.page, ...c } : { ...s.ctx, ...c } })),
  rightOpen: true,
  rightTab: "claude",
  setRight: (open, tab) => set((s) => ({ rightOpen: open, rightTab: tab ?? s.rightTab })),
  inspector: null,
  setInspector: (i) => set({ inspector: i }),
  navCollapsed: false,
  toggleNav: () => set((s) => ({ navCollapsed: !s.navCollapsed })),
  paletteOpen: false,
  setPalette: (o) => set({ paletteOpen: o }),
  claudePrompt: null,
  askClaude: (prompt) => set({ claudePrompt: prompt, rightOpen: true, rightTab: "claude" }),
  consumePrompt: () => {
    const p = get().claudePrompt;
    set({ claudePrompt: null });
    return p;
  },
}));
