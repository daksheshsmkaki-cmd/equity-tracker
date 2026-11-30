/** `npm run check:env` — prints which integrations are configured (never prints secret values). */
import { integrationStatus, claudeConfig } from "../lib/config";

const s = integrationStatus();
console.log("Equity Tracker integration status");
for (const [k, v] of Object.entries(s)) console.log(`  ${k.padEnd(16)} ${v ? "configured" : "not configured (fallback)"}`);
if (s.claude) console.log(`  Claude model     ${claudeConfig().model}`);
if (!s.secUserAgent) console.log("  ! Set SEC_USER_AGENT to a descriptive value with contact details before live SEC requests.");
