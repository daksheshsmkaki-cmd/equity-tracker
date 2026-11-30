"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { PageHeader } from "@/components/shell/AppShell";
import { Spinner } from "@/components/ui";
import { ChartBuilder } from "@/features/charts/ChartBuilder";
import { useAnalystContext } from "@/lib/store/context";
import type { StatementKind } from "@/lib/data-providers/sec";

function Inner() {
  const p = useSearchParams();
  const setCtx = useAnalystContext((s) => s.setCtx);
  useEffect(() => setCtx({ page: "charts", workbookId: undefined }), [setCtx]);
  return (
    <div className="pb-6">
      <PageHeader title="Chart Builder" sub="Financial charts from statements, prices, workbook outputs or pasted Excel tables. Terminal theme for analysis; presentation theme for pitch decks." />
      <div className="px-4">
        <ChartBuilder initial={p.get("ticker") ? { ticker: p.get("ticker")!, metrics: p.get("metrics")?.split(","), statement: (p.get("statement") as StatementKind) ?? "income", freq: (p.get("freq") as any) ?? "annual" } : undefined} />
      </div>
    </div>
  );
}

export default function ChartsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Inner />
    </Suspense>
  );
}
