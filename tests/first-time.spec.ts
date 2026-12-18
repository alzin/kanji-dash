import { expect, test } from "@playwright/test";
import { silenceSavePrompt } from "./helpers/savePrompt";

test.beforeEach(async ({ page }) => {
  await silenceSavePrompt(page);
});

test("a new learner sees what a checkpoint holds before starting, and each first step is counted once", async ({ page }) => {
  const events: string[] = [];
  await page.route("**/api/usage", async (route) => {
    events.push(JSON.parse(route.request().postData() ?? "{}").event);
    await route.fulfill({ status: 204 });
  });
  await page.goto("", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Start playing/ }).click();
  const howto = page.getByTestId("world-howto");
  await expect(howto).toContainText("Meet the words");
  await expect(howto).toContainText("Stack them");
  await expect(howto).toContainText("Run the trail");
  await expect(howto).toContainText("Then type 2 of 3 readings");
  await page.getByRole("link", { name: /Prepare checkpoint/ }).click();
  await expect(page.getByRole("heading", { name: "Meet this region’s words" })).toBeVisible();
  await expect.poll(() => events).toEqual(["first-learn"]);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Meet this region’s words" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(events).toEqual(["first-learn"]);
});

test("a learner with a seal no longer sees the checkpoint steps strip", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("kanji-dash-guest-v1")) return;
    sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify({
      curriculumVersion: 2, selectedLevel: "N5", clearedChapters: [1], gatesCleared: 1, unlockedChapters: [1, 2],
      progress: {}, coins: 50, runsCompleted: 3, streak: { count: 0, last: "" },
    }));
  });
  await page.goto("", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: /Prepare checkpoint/ })).toBeVisible();
  await expect(page.getByTestId("world-howto")).toHaveCount(0);
});

test("Firefly Rescue has no intro screen: it starts at once and leaving goes back to the map", async ({ page }) => {
  await page.goto("run?mode=runner", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Pause adventure" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Light the lantern" })).toHaveCount(0);
  await page.getByRole("button", { name: "Pause adventure" }).click();
  await page.getByRole("button", { name: "Leave · back to the map" }).click();
  await expect(page).not.toHaveURL(/run/);
  await expect(page.getByRole("button", { name: "Light the lantern" })).toHaveCount(0);
});

test("the privacy page describes the anonymous usage counts and no longer promises no analytics", async ({ page }) => {
  await page.goto("privacy", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Anonymous usage counts" })).toBeVisible();
  await expect(page.getByText("no analytics", { exact: false })).toHaveCount(0);
});
