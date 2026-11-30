/**
 * In-memory sliding-window limiter + daily token budget. Suitable for a single server instance / demo.
 * For multi-instance deployments, back this with Postgres or Redis (see docs/DEPLOYMENT.md).
 */
const windows = new Map<string, number[]>();
let budgetDay = "";
let tokensToday = 0;

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryAfterMs: number; remaining: number } {
  const now = Date.now();
  const arr = (windows.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    windows.set(key, arr);
    return { ok: false, retryAfterMs: windowMs - (now - arr[0]), remaining: 0 };
  }
  arr.push(now);
  windows.set(key, arr);
  if (windows.size > 10_000) windows.clear(); // memory guard
  return { ok: true, retryAfterMs: 0, remaining: limit - arr.length };
}

export function budget(maxTokensPerDay: number) {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== budgetDay) {
    budgetDay = day;
    tokensToday = 0;
  }
  return {
    exhausted: tokensToday >= maxTokensPerDay,
    used: tokensToday,
    add: (n: number) => {
      tokensToday += n;
    },
  };
}

export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}
