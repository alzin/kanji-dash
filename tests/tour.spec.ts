import { expect, test, type Page } from "@playwright/test";
import { silenceSavePrompt } from "./helpers/savePrompt";
import { skipTitle } from "./helpers/hub";

test.use({ storageState: { cookies: [], origins: [] } });

const tour = (page: Page) => page.getByTestId("tour");

async function seed(page: Page, steps?: { learned: number[]; stacked: number[]; rescued: number[] }, extra: Record<string, unknown> = {}) {
  await page.addInitScript(({ steps, extra }) => {
    if (sessionStorage.getItem("kanji-dash-guest-v1")) return;
    sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify({
      curriculumVersion: 2, unlockedChapters: [], progress: {}, streak: { count: 0, last: "" }, coins: 0, runsCompleted: 0, gatesCleared: 0,
      clearedChapters: [], selectedLevel: "N5", ...(steps ? { checkpointSteps: steps } : {}), ...extra,
    }));
  }, { steps, extra });
}

async function clickNext(page: Page, times: number) {
  for (let i = 0; i < times; i++) await page.getByTestId("tour-next").click();
}

test.beforeEach(async ({ page }) => {
  await silenceSavePrompt(page);
  await page.route("**/api/auth/session", route => route.fulfill({ json: { user: null } }));
  await page.route("**/api/usage", route => route.fulfill({ status: 204 }));
});

test("a new player is walked through the map, then taps Prepare checkpoint and the flashcard tour picks up", async ({ page }) => {
  await page.goto("", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Start playing/ }).click();
  await expect(tour(page)).toBeVisible();
  await expect(tour(page)).toContainText("Welcome to Kanji Dash");
  await clickNext(page, 5);
  await expect(tour(page)).toContainText("Tap Prepare checkpoint.");
  await expect(page.getByTestId("tour-next")).toHaveCount(0);
  await page.getByRole("link", { name: /Prepare checkpoint/ }).click();
  await expect(page.getByRole("heading", { name: "Meet this region’s words" })).toBeVisible();
  await expect(tour(page)).toContainText("Game 1: meet the words");
  await clickNext(page, 2);
  await expect(tour(page)).toContainText("Tap Next to see the next word.");
  await page.locator("[data-tour='next-word']").click();
  await expect(tour(page)).toHaveCount(0);
  await page.goto("", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: /Prepare checkpoint/ })).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
});

test("Skip tutorial ends every tour, and Show game tips again brings them back", async ({ page }) => {
  await skipTitle(page);
  await page.goto("", { waitUntil: "domcontentloaded" });
  await expect(tour(page)).toBeVisible();
  await page.getByRole("button", { name: "Skip tutorial" }).click();
  await expect(tour(page)).toHaveCount(0);
  await page.getByRole("link", { name: /Prepare checkpoint/ }).click();
  await expect(page.getByRole("heading", { name: "Meet this region’s words" })).toBeVisible();
  await page.waitForTimeout(400);
  await expect(tour(page)).toHaveCount(0);
  await page.goto("./?panel=camp", { waitUntil: "domcontentloaded" });
  await page.getByTestId("replay-tips").click();
  await page.goto("", { waitUntil: "domcontentloaded" });
  await expect(tour(page)).toBeVisible();
});

test("the Tsumiji tour points at the stone and its partner, then waits for the player to drop it", async ({ page }) => {
  await seed(page, { learned: [1], stacked: [], rescued: [] });
  await page.goto("run?gate=1", { waitUntil: "domcontentloaded" });
  await expect(tour(page)).toContainText("Game 2: Tsumiji");
  await clickNext(page, 3);
  await expect(tour(page)).toContainText("Tap this lane twice.");
  const hole = (await page.locator(".tour-hole").boundingBox())!;
  await page.mouse.click(hole.x + hole.width / 2, hole.y + hole.height / 2);
  await page.mouse.click(hole.x + hole.width / 2, hole.y + hole.height / 2);
  await expect(tour(page)).toContainText("That’s a match!");
  await page.getByRole("button", { name: /Play on my own/ }).click();
  await expect(tour(page)).toHaveCount(0);
});

test("the Firefly Rescue tour holds the first gate until the player steers", async ({ page }) => {
  await seed(page, { learned: [1], stacked: [1], rescued: [] });
  await page.goto("run?gate=1", { waitUntil: "domcontentloaded" });
  await expect(tour(page)).toContainText("This is the question");
  await clickNext(page, 3);
  await expect(tour(page)).toContainText("Tap ← or →");
  const before = await page.getByTestId("firefly-score").textContent();
  await page.waitForTimeout(1500);
  await expect(tour(page)).toContainText("Tap ← or →");
  expect(await page.getByTestId("firefly-score").textContent()).toBe(before);
  await page.getByRole("button", { name: "Move left" }).click();
  await expect(tour(page)).toHaveCount(0);
});

test("the seal tour explains the last step and ends when the first reading is checked", async ({ page }) => {
  await seed(page, { learned: [1], stacked: [1], rescued: [1] });
  await page.goto("run?gate=1", { waitUntil: "domcontentloaded" });
  await expect(tour(page)).toContainText("Last step: the seal");
  await clickNext(page, 1);
  await expect(tour(page)).toContainText("Type the reading and tap Check reading.");
  await page.locator("#seal-reading").fill("ひと");
  await page.getByRole("button", { name: "Check reading" }).click();
  await expect(page.getByTestId("seal-feedback")).toBeVisible();
  await expect(tour(page)).toHaveCount(0);
});

test("a player who already earned a seal is not shown any tour", async ({ page }) => {
  await skipTitle(page);
  await seed(page, undefined, { clearedChapters: [1], gatesCleared: 1, unlockedChapters: [1, 2], runsCompleted: 3 });
  await page.goto("", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: /Prepare checkpoint/ })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(tour(page)).toHaveCount(0);
});
