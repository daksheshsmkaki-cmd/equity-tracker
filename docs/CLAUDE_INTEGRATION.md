# Claude integration

## Request path
`ClaudePanel` (browser) → `POST /api/claude` → `lib/claude/server.ts` → Anthropic Messages API (official `@anthropic-ai/sdk`, beta messages endpoint).

- Model: `ANTHROPIC_MODEL` or `claude-opus-5-5`; effort `medium`; adaptive thinking (default on this model); `max_tokens` 16,000.
- Server-side refusal fallback: `betas: ["server-side-fallback-2026-07-01"], fallbacks: "default"`.
- The system prompt is stable and prompt-cached; volatile analyst context (page, ticker, workbook, selected cell) is attached to the latest user turn.
- The request schema (Zod) accepts only messages, context and permissions — clients cannot supply tools or a system prompt. Body ≤ 600 KB, ≤ 40 messages.
- Safeguards: per-IP sliding-window rate limit (default 20 requests / 10 min in demo mode), daily token budget per instance, typed error mapping, 120 s timeout, 2 SDK retries.

## Tools (22, strict schemas)
`get_company_profile, get_financial_statements, get_financial_metric, get_price_history, get_comparable_companies, search_research_documents, get_source_excerpt, inspect_workbook, inspect_workbook_range, get_cell_formula, get_model_dependencies, get_model_assumptions, compare_scenarios, simulate_scenario, propose_cell_edits, calculate_valuation, get_investment_thesis, get_monitored_assumptions, get_catalyst_status, get_earnings_comparison, propose_forecast_revision, generate_research_report`

- Definitions live in `lib/claude/tools.ts` (Zod → JSON Schema, `additionalProperties: false`). The browser re-validates every call before executing (`lib/claude/executor.ts`).
- Calculation tools call the workbook engine or financial engine; Claude never supplies computed outputs.
- `propose_cell_edits` / `propose_forecast_revision` only create **pending proposals**; the UI shows worksheet, cell, original, proposed, reasoning, evidence and recalculated effect with Approve / Reject. Formula cells cannot be edited.
- Authorisation: uploaded (private) workbooks are only readable by tools if the analyst enables "Share private workbook data"; unknown workbook ids are rejected. Research-document sharing has its own toggle.

## Untrusted content
Uploaded documents and source excerpts are returned inside `<untrusted_document>` tags; the system prompt instructs Claude never to follow instructions inside them. Uploads are also scanned with `lib/security/injection.ts` and flagged to the analyst.

## Without an API key
`/api/claude` returns `{mode: "unconfigured"}`. The panel runs `lib/claude/demo.ts`, which calls the same tools and fills fixed templates. Every such answer starts with "Deterministic demo response" and is labelled "not AI-generated". Recorded responses are never presented as live output.

## Live test
`npm run test:claude-live` (runs only when `ANTHROPIC_API_KEY` is set) checks a real round trip and that Claude asks for `calculate_valuation` instead of computing the DCF itself. It has **not** been run in this repository's recorded results because no key was available.
