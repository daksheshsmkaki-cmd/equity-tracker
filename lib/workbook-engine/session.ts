"use client";
import { asset } from "@/lib/site";
import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval";
import { readWorkbook } from "./reader";
import { WorkbookEngine } from "./engine";
import { detectAssumptions, detectOutputs, detectSeries, headlineOutputs, type DetectedAssumption, type DetectedOutput, type DetectedSeries } from "./analysis";
import { SAMPLE_WORKBOOKS } from "@/lib/store/seed";
import type { WorkbookRecord } from "@/lib/store/types";
import type { Scalar } from "./formula/types";

/**
 * Browser workbook sessions. The ORIGINAL uploaded bytes are stored once (IndexedDB) and never modified;
 * scenario edits live as overrides on the in-memory engine and are applied to a copy at export time.
 */
export interface WorkbookSession {
  id: string;
  name: string;
  bytes: Uint8Array;
  engine: WorkbookEngine;
  assumptions: DetectedAssumption[];
  outputs: DetectedOutput[];
  headline: DetectedOutput[];
  series: DetectedSeries[];
  sha256: string;
}

const sessions = new Map<string, Promise<WorkbookSession>>();

async function sha256(bytes: Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function safeIdbGet(key: string): Promise<Uint8Array | undefined> {
  try {
    return (await idbGet(key)) as Uint8Array | undefined;
  } catch {
    return undefined;
  }
}

async function safeIdbSet(key: string, v: Uint8Array) {
  try {
    await idbSet(key, v);
  } catch {
    /* private mode: session-only */
  }
}

export async function storeUpload(file: File): Promise<WorkbookRecord & { bytes: Uint8Array }> {
  if (file.size > 25 * 1024 * 1024) throw new Error("Workbook exceeds the 25 MB limit");
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Only .xlsx workbooks are supported (save .xls/.xlsm as .xlsx)");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = await sha256(bytes);
  const id = `wb-${hash.slice(0, 12)}`;
  await safeIdbSet(`wb:${id}`, bytes);
  return { id, name: file.name, origin: "upload", size: bytes.byteLength, sha256: hash, uploadedAt: new Date().toISOString(), bytes };
}

export async function deleteStoredWorkbook(id: string) {
  sessions.delete(id);
  try {
    await idbDel(`wb:${id}`);
  } catch {
    /* ignore */
  }
}

export function sampleRecord(id: string): WorkbookRecord | null {
  const s = SAMPLE_WORKBOOKS.find((w) => w.id === id);
  if (!s) return null;
  return { id: s.id, name: s.name, origin: "sample", ticker: s.ticker, size: 0, sha256: "", uploadedAt: "", sampleUrl: asset(`/sample-models/${s.name}`) };
}

export function openSession(id: string, uploaded?: Uint8Array, name?: string): Promise<WorkbookSession> {
  const existing = sessions.get(id);
  if (existing && !uploaded) return existing;
  const p = (async () => {
    let bytes = uploaded ?? (await safeIdbGet(`wb:${id}`));
    let fileName = name;
    const sample = sampleRecord(id);
    if (!bytes && sample) {
      const res = await fetch(sample.sampleUrl!);
      if (!res.ok) throw new Error(`Could not load ${sample.name}`);
      bytes = new Uint8Array(await res.arrayBuffer());
      fileName = sample.name;
    }
    if (!bytes) throw new Error("Workbook not found in this browser. Re-upload the file.");
    const model = await readWorkbook(bytes, fileName ?? sample?.name ?? id);
    const engine = new WorkbookEngine(model);
    engine.recalc();
    const outputs = detectOutputs(engine);
    return {
      id,
      name: fileName ?? sample?.name ?? id,
      bytes,
      engine,
      assumptions: detectAssumptions(engine),
      outputs,
      headline: headlineOutputs(outputs),
      series: detectSeries(engine),
      sha256: await sha256(bytes),
    };
  })();
  sessions.set(id, p);
  p.catch(() => sessions.delete(id));
  return p;
}

/** Evaluate outputs with temporary edits, restoring the engine's previous overrides afterwards. */
export function simulate(engine: WorkbookEngine, edits: Record<string, number>, outputKeys: string[], opts: { fromOriginal?: boolean } = {}): Record<string, Scalar> {
  const before = engine.getOverrides();
  try {
    engine.clearInputs();
    engine.setInputs(opts.fromOriginal ? edits : { ...before, ...edits });
    engine.recalc();
    return Object.fromEntries(outputKeys.map((k) => [k, engine.get(k)]));
  } finally {
    engine.clearInputs();
    engine.setInputs(before);
    engine.recalc();
  }
}
