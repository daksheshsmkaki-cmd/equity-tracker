import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readWorkbook } from "../../lib/workbook-engine/reader";
import { WorkbookEngine } from "../../lib/workbook-engine/engine";
const expected = JSON.parse(fs.readFileSync(new URL("../../fixtures/synthetic/expected_calculations.json", import.meta.url), "utf8"));

const usd = (n: number) => `$${n.toFixed(2)}`;

async function fresh(page: Page) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Research Overview" })).toBeVisible();
}

test("public demo opens on the research workspace with coverage and alerts", async ({ page }) => {
  await fresh(page);
  await expect(page.locator("main").getByRole("link", { name: "SYN.MHP", exact: true }).first()).toBeVisible();
  await expect(page.getByText("Material alerts").first()).toBeVisible();
  await expect(page.getByText(/Holding period review within 30 days|Holding period ends in/).first()).toBeVisible();
});

test("company financial statements (SEC) and one-year price chart with exports", async ({ page }) => {
  await page.goto("/company?t=HCA&tab=financials");
  await expect(page.locator("tr", { hasText: "Revenue" }).first()).toContainText("64,968.0");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV", exact: true }).first().click();
  expect((await dl).suggestedFilename()).toMatch(/HCA_income_annual\.csv/);

  await page.goto("/company?t=SYN.MHP&tab=chart");
  await expect(page.getByText("SYNTHETIC PRICES")).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  const dl2 = page.waitForEvent("download");
  await page.getByRole("button", { name: "XLSX" }).first().click();
  expect((await dl2).suggestedFilename()).toMatch(/SYN\.MHP_1Y_prices\.xlsx/);
});

test("model laboratory: edit an assumption, recalculate, compare scenarios, sensitivity, export with formulas", async ({ page }) => {
  await fresh(page);
  await page.goto("/lab/model?id=wb-master");
  await expect(page.getByText("Implied share price (price target)").first()).toBeVisible();
  await expect(page.getByText(usd(expected.master.cases.base.sharePrice)).first()).toBeVisible();
  await page.getByRole("button", { name: "Controls" }).click();
  const control = page.locator("div.px-3.py-2", { has: page.getByRole("button", { name: "Assumptions!F10", exact: true }) });
  const box = control.getByRole("textbox");
  await box.fill("0");
  await box.press("Enter");
  await expect(page.getByText(usd(expected.master.sensitivity.sharePrice)).first()).toBeVisible();
  await expect(page.getByText("1 analyst edit(s) · unsaved")).toBeVisible();

  await page.getByRole("tab", { name: "Scenarios" }).click();
  await expect(page.getByRole("cell", { name: /Bear case/ }).first()).toBeVisible();
  await expect(page.locator("td", { hasText: usd(expected.master.cases.bull.sharePrice) }).first()).toBeVisible();
  await expect(page.getByText(/Sequential attribution/)).toBeVisible();

  await page.getByRole("tab", { name: "Sensitivity" }).click();
  await expect(page.getByText(/full workbook recalculations/)).toBeVisible();

  await page.getByRole("tab", { name: "History & export" }).click();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export modified workbook/ }).click();
  const file = await (await dl).path();
  const e = new WorkbookEngine(await readWorkbook(new Uint8Array(fs.readFileSync(file!))));
  expect(e.info("Assumptions!F10").value).toBe(0);
  expect(e.info("Revenue Build!F26").formula).toBe("F24*F25");
  e.recalc();
  expect(e.getName("Share_Price") as number).toBeCloseTo(expected.master.sensitivity.sharePrice, 6);
});

test("Claude analyst (deterministic demo without API key) proposes edits that require approval", async ({ page }) => {
  await page.goto("/lab/model?id=wb-master");
  await expect(page.getByText("Implied share price (price target)").first()).toBeVisible();
  await page.getByRole("button", { name: /What happens to my price target if revenue growth slows by 300 basis points/ }).click();
  await expect(page.getByText(/Deterministic demo response/)).toBeVisible();
  await expect(page.getByText("Proposed cell edits")).toBeVisible();
  await page.getByRole("button", { name: "Approve & save scenario" }).click();
  await expect(page).toHaveURL(/tab=scenarios/);
  await expect(page.getByText("Demo-suggested").first()).toBeVisible();
});

test("create an investment thesis, configure a rule, and see holding-period review alerts", async ({ page }) => {
  await fresh(page);
  await page.goto("/thesis/new?ticker=SYN.SUM");
  await page.getByLabel("Thesis title").fill("Outpatient mix shift drives margin expansion");
  await page.getByPlaceholder(/Claim \(testable/).fill("EBITDA margin at least 17% by FY2027");
  await page.getByRole("button", { name: "Approve & save baseline" }).click();
  await expect(page).toHaveURL(/\/thesis\/view\/?\?id=thesis_/);
  await expect(page.getByText("approved").first()).toBeVisible();
  await page.getByRole("tab", { name: /Rules/ }).click();
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(page.getByText(/Rule saved/)).toBeVisible();

  await page.goto("/alerts");
  await expect(page.getByText(/Holding period/).first()).toBeVisible();
});

test("historical earnings replay triggers the margin rule with verified SEC data", async ({ page }) => {
  await page.goto("/replay");
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Next step", exact: true }).click();
  await expect(page.getByText("As of Oct 31, 2024")).toBeVisible();
  const row = page.locator("tr", { hasText: "Derived EBITDA margin > 100 bps below approved forecast" });
  await expect(row).toContainText("TRUE");
  await expect(row).toContainText("18.66%");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Next step", exact: true }).click();
  await expect(page.getByText("Holding period review within 30 days").first()).toBeVisible();
});

test("holdings review export and demo reset", async ({ page }) => {
  await page.goto("/reviews?ticker=SYN.MHP");
  await page.getByRole("button", { name: "Generate draft" }).click();
  await expect(page.getByText(/Holdings Review — Meridian/).first()).toBeVisible();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "MD", exact: true }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.md$/);

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search tickers/).fill("Reset");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Research Overview" })).toBeVisible();
});
