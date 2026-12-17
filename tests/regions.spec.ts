import { expect, test } from "@playwright/test";
import { completePreparation } from "./helpers/preparation";
import { silenceSavePrompt } from "./helpers/savePrompt";

test.beforeEach(({ page }) => silenceSavePrompt(page));

test("short checkpoints open the next focused set immediately and survive reload", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install();
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.goto("run?mode=runner&gate=13", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "This N5 checkpoint is locked" })).toBeVisible();
  await page.goto("./?panel=camp", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("stat-seals")).toHaveText("0/196");
  await page.goto("run?mode=runner&gate=1", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("region", { name: "Words in this run" }).getByRole("button")).toHaveCount(5);
  await completePreparation(page, { advanceClock: true });
  await expect.poll(() => page.evaluate(() => typeof (window as any).__kanjiDashPause)).toBe("function");
  await page.keyboard.press("ArrowUp");
  await page.clock.fastForward(20_000);
  await expect(page.getByRole("heading", { name: "Checkpoint cleared!", exact: true })).toBeVisible();
  await expect(page.getByText("Next region open: Counting to Ten · 5 kanji", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Prepare next region", exact: true }).click();
  await expect(page).toHaveURL(/gate=13/);
  await expect(page.getByRole("region", { name: "Words in this run" }).getByRole("button")).toHaveCount(5);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Learn before you run", exact: true })).toBeVisible();
  const save = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));
  expect(save.curriculumVersion).toBe(2);
  expect(save.clearedChapters).toEqual([1]);
  expect(save.coins).toBe(50);
  expect(Object.keys(save.progress).sort()).toEqual(["一", "二", "三", "四", "五"].sort());
  await page.goto("./?panel=camp", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("stat-seals")).toHaveText("1/196");
});
