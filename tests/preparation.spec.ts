import { expect, test } from "@playwright/test";
import { studyWords, recallWords } from "./helpers/preparation";
import { silenceSavePrompt } from "./helpers/savePrompt";

test.beforeEach(({ page }) => silenceSavePrompt(page));

test("requires every word and both recall checks without grading preparation", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install();
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.goto("run?mode=runner&gate=1", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Learn before you run" })).toBeVisible();
  const before = await page.evaluate(() => sessionStorage.getItem("kanji-dash-guest-v1"));
  await expect(page.getByRole("button", { name: "Check my recall" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next word" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Start run", exact: true })).toHaveCount(0);
  await page.clock.fastForward(100_000);
  await expect(page.getByLabel("Kanji runner game")).toHaveCount(0);

  const list = page.getByRole("region", { name: "Words in this run" });
  await expect(list.getByRole("status")).toHaveText("1 / 5 words viewed");
  await list.getByRole("button").last().click();
  await expect(list.getByRole("status")).toHaveText("2 / 5 words viewed");
  await list.getByRole("button").first().click();
  await page.getByRole("region", { name: "Study this word" }).locator("summary").click();
  await expect(page.getByLabel("Trace 一", { exact: true })).toBeVisible();
  await expect(page.getByTestId("stroke-guide").locator("path")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Watch order", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Practice writing this kanji" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "I’ve studied this word" })).toHaveCount(0);

  const answers = await studyWords(page);
  const recall = page.getByRole("region", { name: "Recall check" });
  await expect(recall.locator("ruby")).toHaveCount(0);
  const choices = recall.getByRole("group", { name: "Answer choices" }).getByRole("button");
  for (let i = 0; i < 3; i++) {
    if ((await choices.nth(i).textContent()) !== answers[0]!.reading) { await choices.nth(i).click(); break; }
  }
  await expect(recall.getByRole("status")).toContainText("Let’s learn that once more.");
  await page.clock.fastForward(2_000);
  await expect(page.getByText("Check 1 of 10", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try this word again" })).toHaveCount(0);
  await expect(recall.getByRole("button", { name: answers[0]!.reading, exact: true })).toBeEnabled();

  await recall.getByRole("button", { name: answers[0]!.reading, exact: true }).click();
  await expect(recall.getByRole("status")).toContainText("Correct.");
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toHaveCount(0);
  await expect(recall.getByRole("button", { name: answers[0]!.reading, exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Back to word list", exact: true }).click();
  await page.clock.fastForward(2_000);
  await expect(page.getByRole("heading", { name: "Learn before you run", exact: true })).toBeVisible();
  await list.getByRole("button").last().click();
  await page.getByRole("button", { name: "Check my recall", exact: true }).click();
  await recallWords(page, answers);
  expect(await page.evaluate(() => sessionStorage.getItem("kanji-dash-guest-v1"))).toBe(before);
  await expect(page.getByRole("button", { name: "Start run", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Kanji runner game")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.clock.fastForward(20_000);
  await expect(page.getByRole("heading", { name: "Checkpoint cleared!", exact: true })).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Learn before you run" })).toBeVisible();
});

test("reload and checkpoint links always enter preparation", async ({ page }) => {
  await page.goto("run?mode=runner&gate=1", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Learn before you run" })).toBeVisible();
  await page.getByRole("region", { name: "Words in this run" }).getByRole("button").last().click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Learn before you run" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Words in this run" }).getByRole("status")).toHaveText("1 / 5 words viewed");
  await expect(page.getByLabel("Kanji runner game")).toHaveCount(0);
});
