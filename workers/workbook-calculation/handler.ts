/**
 * Isolated workbook recalculation handler shared by the HTTP worker (server.ts) and /api/workbook/recalc.
 * Accepts a workbook (base64) + approved numeric input edits, recalculates with the Equity Tracker engine,
 * returns requested outputs and formula errors, and optionally the patched workbook. Never executes macros
 * and never fetches external links (external references evaluate to #REF!).
 */
import { z } from "zod";
import { readWorkbook } from "@/lib/workbook-engine/reader";
import { WorkbookEngine } from "@/lib/workbook-engine/engine";
import { patchWorkbook } from "@/lib/workbook-engine/export";
import { isError } from "@/lib/workbook-engine/formula/types";

export const RecalcRequest = z.object({
  workbookBase64: z.string().max(36_000_000),
  fileName: z.string().max(200).default("workbook.xlsx"),
  edits: z.array(z.object({ cell: z.string().regex(/^.+![A-Z]{1,3}\d{1,7}$/), value: z.number() })).max(500),
  outputs: z.array(z.string().regex(/^.+![A-Z]{1,3}\d{1,7}$/)).max(500).default([]),
  returnWorkbook: z.boolean().default(false),
});

export async function handleRecalc(input: unknown, limits = { timeoutMs: 20_000 }) {
  const req = RecalcRequest.parse(input);
  const bytes = Uint8Array.from(Buffer.from(req.workbookBase64, "base64"));
  const work = (async () => {
    const model = await readWorkbook(bytes, req.fileName);
    const engine = new WorkbookEngine(model);
    for (const e of req.edits) engine.setInput(e.cell, e.value);
    const calc = engine.recalc();
    const outputs = Object.fromEntries(req.outputs.map((k) => {
      const v = engine.get(k);
      return [k, isError(v) ? v.code : v];
    }));
    let workbookBase64: string | undefined;
    if (req.returnWorkbook) {
      const p = await patchWorkbook(bytes, model, req.edits.map((e) => ({ sheet: e.cell.slice(0, e.cell.lastIndexOf("!")), addr: e.cell.slice(e.cell.lastIndexOf("!") + 1), value: e.value })), { computed: (k) => engine.get(k) });
      workbookBase64 = Buffer.from(p.bytes).toString("base64");
    }
    return { outputs, errors: calc.errors.slice(0, 200), circular: calc.circular.slice(0, 50), durationMs: calc.durationMs, compatibility: model.report, workbookBase64 };
  })();
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Recalculation timed out")), limits.timeoutMs));
  return Promise.race([work, timeout]);
}
