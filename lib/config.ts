import { z } from "zod";

/** Server-side environment validation. Every integration is optional; missing ones degrade to labelled fallbacks. */
const Env = z.object({
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().optional(),
  SEC_USER_AGENT: z.string().optional(),
  MARKET_DATA_PROVIDER: z.enum(["alphavantage", "fmp", "finnhub", ""]).optional(),
  MARKET_DATA_API_KEY: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  WORKBOOK_WORKER_URL: z.string().url().optional().or(z.literal("")),
  WORKBOOK_WORKER_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  EMAIL_API_KEY: z.string().optional(),
  DEMO_MODE: z.enum(["true", "false", ""]).optional(),
  CLAUDE_DEMO_REQUESTS_PER_10MIN: z.string().optional(),
  CLAUDE_DAILY_TOKEN_BUDGET: z.string().optional(),
});

export type ServerEnv = z.infer<typeof Env>;

export function serverEnv(): ServerEnv {
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    console.warn("[config] invalid environment:", parsed.error.issues.map((i) => i.path.join(".")).join(", "));
    return {} as ServerEnv;
  }
  return parsed.data;
}

export const DEFAULT_MODEL = "claude-opus-5-5";

export function claudeConfig() {
  const e = serverEnv();
  return {
    configured: !!e.ANTHROPIC_API_KEY,
    model: e.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL,
    demoMode: e.DEMO_MODE !== "false",
    perWindow: Number(e.CLAUDE_DEMO_REQUESTS_PER_10MIN ?? 20),
    dailyTokens: Number(e.CLAUDE_DAILY_TOKEN_BUDGET ?? 400_000),
  };
}

export function integrationStatus() {
  const e = serverEnv();
  return {
    claude: !!e.ANTHROPIC_API_KEY,
    secUserAgent: !!e.SEC_USER_AGENT,
    marketData: !!(e.MARKET_DATA_PROVIDER && e.MARKET_DATA_API_KEY),
    supabase: !!(e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    workbookWorker: !!e.WORKBOOK_WORKER_URL,
    email: !!e.EMAIL_API_KEY,
    cron: !!e.CRON_SECRET,
    demoMode: e.DEMO_MODE !== "false",
  };
}
