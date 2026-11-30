/** `npx tsx scripts/capture-screenshots.ts` (app running on :3000) — regenerates docs/screenshots/*.png */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const OUT = path.resolve(import.meta.dirname, "../docs/screenshots");
fs.mkdirSync(OUT, { recursive: true });

const shots: { name: string; url: string; before?: (p: import("@playwright/test").Page) => Promise<void> }[] = [
  { name: "01-research-overview", url: "/" },
  { name: "02-model-lab-assumptions", url: "/lab/model?id=wb-master" },
  { name: "03-model-lab-viewer", url: "/lab/model?id=wb-master&tab=viewer&cell=Revenue%20Build!F26" },
  { name: "04-scenarios", url: "/lab/model?id=wb-master&tab=scenarios" },
  { name: "05-sensitivity", url: "/lab/model?id=wb-master&tab=sensitivity" },
  { name: "06-hca-financials", url: "/company?t=HCA&tab=financials" },
  { name: "07-price-chart", url: "/company?t=SYN.MHP&tab=chart" },
  { name: "08-comparables", url: "/company?t=SYN.MHP&tab=comps" },
  {
    name: "09-replay-q3-2024",
    url: "/replay",
    before: async (p) => {
      for (let i = 0; i < 3; i++) await p.getByRole("button", { name: "Next step", exact: true }).click();
    },
  },
  { name: "10-thesis-monitor", url: "/thesis/view?id=thesis-mhp" },
  {
    name: "11-claude-demo",
    url: "/lab/model?id=wb-master",
    before: async (p) => {
      await p.getByRole("button", { name: /What happens to my price target if revenue growth slows/ }).click();
      await p.getByText("Proposed cell edits").waitFor();
    },
  },
  { name: "12-light-theme", url: "/", before: async (p) => p.getByRole("button", { name: "Toggle theme" }).click() },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(BASE);
await page.evaluate(() => localStorage.clear());
for (const s of shots) {
  await page.goto(BASE + s.url);
  await page.waitForTimeout(2500);
  if (s.before) await s.before(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `${s.name}.png`) });
  console.log("captured", s.name);
}
await browser.close();
