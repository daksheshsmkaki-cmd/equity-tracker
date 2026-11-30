import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { apiToolDefinitions } from "./tools";
import { SYSTEM_PROMPT, contextBlock } from "./system";
import { claudeConfig } from "@/lib/config";

/** Request shape accepted from the browser. Tools and system prompt are server-defined; clients cannot inject them. */
const Block = z.union([
  z.object({ type: z.literal("text"), text: z.string().max(40_000) }),
  z.object({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal("tool_result"), tool_use_id: z.string(), content: z.string().max(60_000), is_error: z.boolean().optional() }),
  z.object({ type: z.literal("thinking"), thinking: z.string(), signature: z.string() }).passthrough(),
  z.object({ type: z.literal("redacted_thinking"), data: z.string() }),
  z.object({ type: z.literal("fallback") }).passthrough(),
]);

export const ClaudeRequest = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.union([z.string().max(20_000), z.array(Block).max(60)]) }))
    .min(1)
    .max(40),
  context: z.record(z.string(), z.unknown()).default({}),
  permissions: z.object({ modelData: z.boolean(), research: z.boolean() }).default({ modelData: false, research: true }),
});
export type ClaudeRequest = z.infer<typeof ClaudeRequest>;

export interface ClaudeTurn {
  mode: "live";
  model: string;
  content: unknown[];
  stop_reason: string | null;
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
  servedBy?: string;
}

let client: Anthropic | null = null;
function getClient() {
  client ??= new Anthropic({ timeout: 120_000, maxRetries: 2 });
  return client;
}

/** One Messages API call. The browser runs the tool loop so workbook data never leaves the analyst's session unless authorised. */
export async function claudeTurn(req: ClaudeRequest): Promise<ClaudeTurn> {
  const cfg = claudeConfig();
  const messages = req.messages.map((m) => ({ ...m })) as Anthropic.Beta.Messages.BetaMessageParam[];
  // Attach the (volatile) analyst context to the latest user text turn — after the cached system prompt and tools.
  const last = messages[messages.length - 1];
  if (last.role === "user" && typeof last.content === "string") {
    last.content = [
      { type: "text", text: contextBlock(req.context, req.permissions) },
      { type: "text", text: last.content },
    ];
  }
  const res = await getClient().beta.messages.create({
    model: cfg.model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    tools: apiToolDefinitions() as Anthropic.Beta.Messages.BetaTool[],
    messages,
  });
  return {
    mode: "live",
    model: res.model,
    content: res.content as unknown[],
    stop_reason: res.stop_reason,
    usage: {
      input_tokens: res.usage.input_tokens,
      output_tokens: res.usage.output_tokens,
      cache_read_input_tokens: res.usage.cache_read_input_tokens,
      cache_creation_input_tokens: res.usage.cache_creation_input_tokens,
    },
    servedBy: res.model,
  };
}

export function classifyError(e: unknown): { status: number; message: string } {
  if (e instanceof Anthropic.RateLimitError) return { status: 429, message: "Claude API rate limit reached. Try again shortly." };
  if (e instanceof Anthropic.AuthenticationError) return { status: 502, message: "Claude API key was rejected. Check ANTHROPIC_API_KEY." };
  if (e instanceof Anthropic.BadRequestError) return { status: 400, message: `Claude API rejected the request: ${e.message}` };
  if (e instanceof Anthropic.APIConnectionTimeoutError) return { status: 504, message: "Claude API request timed out." };
  if (e instanceof Anthropic.APIConnectionError) return { status: 502, message: "Could not reach the Claude API." };
  if (e instanceof Anthropic.APIError) return { status: 502, message: `Claude API error (${e.status ?? "unknown"}).` };
  return { status: 500, message: "Unexpected error calling Claude." };
}
