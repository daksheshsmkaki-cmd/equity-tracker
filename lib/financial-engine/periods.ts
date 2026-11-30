/**
 * Fiscal period normalisation. Handles fiscal year ends that differ from December, cumulative
 * year-to-date cash flow disclosures (10-Q cash flow statements are YTD) and LTM construction.
 */

export interface PeriodValue {
  /** ISO date of period start */
  start?: string;
  /** ISO date of period end */
  end: string;
  value: number;
  /** "FY", "Q1".."Q4", "YTD-6M", etc. */
  fp?: string;
  fy?: number;
  filed?: string;
}

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function durationMonths(p: { start?: string; end: string }): number | null {
  if (!p.start) return null;
  return Math.round(daysBetween(p.start, p.end) / 30.44);
}

/** Label a period: fiscal year/quarter derived from period end date and fiscal year-end month. */
export function fiscalLabel(end: string, months: number, fiscalYearEndMonth = 12): string {
  const d = new Date(end + "T00:00:00Z");
  const m = d.getUTCMonth() + 1;
  let fy = d.getUTCFullYear();
  if (m > fiscalYearEndMonth) fy += 1;
  if (months >= 11) return `FY${fy}`;
  const monthsIntoFy = ((m - fiscalYearEndMonth + 12 - 1) % 12) + 1;
  const q = Math.ceil(monthsIntoFy / 3);
  return `Q${q} FY${fy}`;
}

/**
 * Convert cumulative YTD values (3, 6, 9, 12 months sharing a fiscal-year start) into discrete quarters.
 * Returns null for a quarter when its predecessor YTD value is unavailable — never assumes zero.
 */
export function ytdToQuarters(ytd: PeriodValue[]): { end: string; value: number | null; derived: boolean }[] {
  const byStart = new Map<string, PeriodValue[]>();
  for (const p of ytd) {
    if (!p.start) continue;
    if (!byStart.has(p.start)) byStart.set(p.start, []);
    byStart.get(p.start)!.push(p);
  }
  const out: { end: string; value: number | null; derived: boolean }[] = [];
  for (const series of byStart.values()) {
    series.sort((a, b) => a.end.localeCompare(b.end));
    let prev: PeriodValue | null = null;
    for (const p of series) {
      const months = durationMonths(p)!;
      if (months <= 3) out.push({ end: p.end, value: p.value, derived: false });
      else if (prev && durationMonths(prev)! === months - 3) out.push({ end: p.end, value: p.value - prev.value, derived: true });
      else out.push({ end: p.end, value: null, derived: true });
      prev = p;
    }
  }
  return out.sort((a, b) => a.end.localeCompare(b.end));
}

/** Last-twelve-months: sum of the four most recent discrete quarters ending on or before `asOf`. */
export function ltm(quarters: { end: string; value: number | null }[], asOf?: string): { value: number | null; periods: string[] } {
  const eligible = quarters.filter((q) => !asOf || q.end <= asOf).sort((a, b) => b.end.localeCompare(a.end)).slice(0, 4);
  if (eligible.length < 4 || eligible.some((q) => q.value === null)) return { value: null, periods: eligible.map((q) => q.end) };
  // ensure the four quarters are contiguous (~1 year span)
  const span = daysBetween(eligible[3].end, eligible[0].end);
  if (span < 250 || span > 300) return { value: null, periods: eligible.map((q) => q.end) };
  return { value: eligible.reduce((s, q) => s + (q.value as number), 0), periods: eligible.map((q) => q.end) };
}

/** Prefer the most recently filed value for a period known as of `asOf` (as-of / restatement aware). */
export function asOfValue<T extends { end: string; start?: string; filed?: string }>(facts: T[], asOf: string): T | null {
  const known = facts.filter((f) => !f.filed || f.filed <= asOf);
  if (!known.length) return null;
  return known.sort((a, b) => (b.filed ?? "").localeCompare(a.filed ?? ""))[0];
}
