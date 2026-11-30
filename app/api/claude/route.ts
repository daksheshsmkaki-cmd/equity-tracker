import { NextResponse } from "next/server";
import { claudeConfig } from "@/lib/config";
import { ClaudeRequest, claudeTurn, classifyError } from "@/lib/claude/server";
import { budget, clientKey, rateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET() {
  const cfg = claudeConfig();
  return NextResponse.json({ configured: cfg.configured, model: cfg.configured ? cfg.model : null, demoMode: cfg.demoMode });
}

export async function POST(req: Request) {
  const cfg = claudeConfig();
  if (!cfg.configured) return NextResponse.json({ mode: "unconfigured", message: "ANTHROPIC_API_KEY is not configured on this deployment." }, { status: 200 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 600_000) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  const rl = rateLimit(`claude:${clientKey(req)}`, cfg.demoMode ? cfg.perWindow : cfg.perWindow * 5, 10 * 60 * 1000);
  if (!rl.ok) return NextResponse.json({ error: "Rate limit reached for this session. Try again later.", retryAfterMs: rl.retryAfterMs }, { status: 429 });
  const b = budget(cfg.dailyTokens);
  if (b.exhausted) return NextResponse.json({ error: "Daily Claude budget for this deployment is exhausted." }, { status: 429 });
  let body: ClaudeRequest;
  try {
    body = ClaudeRequest.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: "Invalid request", detail: e instanceof Error ? e.message.slice(0, 500) : undefined }, { status: 400 });
  }
  try {
    const turn = await claudeTurn(body);
    b.add(turn.usage.input_tokens + turn.usage.output_tokens);
    return NextResponse.json({ ...turn, budget: { usedToday: b.used + turn.usage.input_tokens + turn.usage.output_tokens, limit: cfg.dailyTokens } });
  } catch (e) {
    const { status, message } = classifyError(e);
    return NextResponse.json({ error: message }, { status });
  }
}
