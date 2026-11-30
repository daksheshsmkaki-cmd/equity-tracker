"use client";
import { useEffect, useState } from "react";
import { syntheticPrices } from "@/lib/data/client";
import { useWorkspace } from "@/lib/store/workspace";

export interface Quote {
  price: number;
  prevClose: number | null;
  asOf: string;
  basis: "synthetic" | "manual";
  source: string;
}

/** Latest available price per ticker: synthetic fixture for SYN.*, analyst-entered for real tickers, else none. */
export function useQuotes(): Record<string, Quote> {
  const manual = useWorkspace((s) => s.manualPrices);
  const [synth, setSynth] = useState<Record<string, Quote>>({});
  useEffect(() => {
    syntheticPrices()
      .then((m) => {
        const out: Record<string, Quote> = {};
        for (const [t, bars] of m) {
          const last = bars.at(-1)!;
          out[t] = { price: last.close, prevClose: bars.at(-2)?.close ?? null, asOf: last.time, basis: "synthetic", source: "synthetic price fixture" };
        }
        setSynth(out);
      })
      .catch(() => undefined);
  }, []);
  const out: Record<string, Quote> = { ...synth };
  for (const [t, m] of Object.entries(manual)) out[t] = { price: m.price, prevClose: null, asOf: m.asOf, basis: "manual", source: m.source };
  return out;
}
