import { describe, expect, it } from "vitest";
import { claudeTurn } from "@/lib/claude/server";

/**
 * Live Claude API test. Runs only when ANTHROPIC_API_KEY is set (`npm run test:claude-live`); skipped otherwise.
 * Verifies a real round trip and that Claude requests a deterministic tool rather than computing a DCF itself.
 */
const live = !!process.env.ANTHROPIC_API_KEY;

describe.skipIf(!live)("live Claude integration", () => {
  it("returns a tool_use request for a valuation calculation", async () => {
    const turn = await claudeTurn({
      messages: [{ role: "user", content: "Use calculate_valuation: perpetuity DCF with FCFF [100, 110, 121], WACC 9%, terminal growth 2.5%, net debt 200, 10 diluted shares." }],
      context: { page: "test" },
      permissions: { modelData: false, research: false },
    });
    expect(turn.mode).toBe("live");
    expect(turn.usage.input_tokens).toBeGreaterThan(0);
    const toolUse = (turn.content as { type: string; name?: string }[]).find((b) => b.type === "tool_use");
    expect(toolUse?.name).toBe("calculate_valuation");
  }, 120_000);
});
