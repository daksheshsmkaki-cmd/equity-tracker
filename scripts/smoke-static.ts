/**
 * Smoke test for the static (GitHub Pages) build.
 *   npx tsx scripts/smoke-static.ts https://<user>.github.io/equity-tracker
 * Exits non-zero if any key flow fails or the page logs errors.
 */
import { chromium } from "@playwright/test";

const BASE = (process.argv[2] ?? "http://localhost:4173/equity-tracker").replace(/\/$/, "");
const checks: [string, string, (p: import("@playwright/test").Page) => Promise<void>][] = [
  ["Overview", "/", async (p) => void (await p.getByRole("heading", { name: "Research Overview" }).waitFor())],
  ["SEC statements (HCA)", "/company/?t=HCA&tab=financials", async (p) => void (await p.locator("tr", { hasText: "Revenue" }).first().getByText("64,968.0").waitFor())],
  ["Price chart (synthetic)", "/company/?t=SYN.MHP&tab=chart", async (p) => void (await p.locator("canvas").first().waitFor())],
  ["Model lab recalculation", "/lab/model/?id=wb-master", async (p) => void (await p.getByText("$66.12").first().waitFor())],
  [
    "Claude demo proposal",
    "/lab/model/?id=wb-master",
    async (p) => {
      await p.getByRole("button", { name: /What happens to my price target if revenue growth slows/ }).click();
      await p.getByText("Proposed cell edits").waitFor();
    },
  ],
  ["Historical replay", "/replay/", async (p) => void (await p.getByText("Historical investment replay").first().waitFor())],
  ["Thesis", "/thesis/view/?id=thesis-mhp", async (p) => void (await p.getByText("Facility expansion with reimbursement-led margin stability").first().waitFor())],
  ["Sample model download", "/lab/", async (p) => {
    const dl = p.waitForEvent("download");
    await p.getByTitle("Download original").first().click();
    if (!(await dl).suggestedFilename().endsWith(".xlsx")) throw new Error("bad download");
  }],
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => r.status() >= 400 && !r.url().includes("favicon") && errors.push(`${r.status()} ${r.url()}`));
let failed = 0;
for (const [name, path, fn] of checks) {
  try {
    await page.goto(BASE + path);
    await fn(page);
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e instanceof Error ? e.message.split("\n")[0] : e}`);
  }
}
await browser.close();
if (errors.length) console.log("Errors seen:\n " + [...new Set(errors)].join("\n "));
process.exit(failed || errors.length ? 1 : 0);
