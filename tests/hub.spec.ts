import { expect, test, type Page } from "@playwright/test";
import { CURRICULUM_VERSION, JOURNEY_STOPS, LEVEL_CHAPTERS } from "../src/data";
import { silenceSavePrompt } from "./helpers/savePrompt";
import { campPanel } from "./helpers/hub";

const canvas = (page: Page) => page.locator("canvas[data-ready]");
const title = (page: Page) => page.getByRole("heading", { name: "Learn kanji by playing." });

test.beforeEach(({ page }) => silenceSavePrompt(page));

test("a new traveller meets the title over the map, starts at the trailhead, and is not greeted twice", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await expect(title(page)).toBeVisible();
  await expect(canvas(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath("title-over-map.png") });
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(title(page)).toHaveCount(0);
  const trailhead = page.getByRole("region", { name: "The First Five checkpoint" });
  await expect(trailhead.getByText("YOU ARE HERE · N5 · REGION 1 OF 19")).toBeVisible();
  await expect(trailhead.getByRole("link", { name: "Walk today’s trail" })).toHaveAttribute("href", /mode=expedition/);
  await expect(trailhead.getByRole("link", { name: "Prepare checkpoint" })).toHaveAttribute("href", /gate=1/);
  await page.screenshot({ path: info.outputPath("map-start.png") });

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(canvas(page)).toBeVisible();
  await expect(title(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Kanji Dash title screen" }).click();
  await expect(title(page)).toBeVisible();
  await expect(page).toHaveURL(/title=true/);
  await page.getByRole("button", { name: "Start playing" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(errors).toEqual([]);
});

test("camp opens from the HUD and from the tent; Escape and Back both return to the map", async ({ page }, info) => {
  await page.addInitScript((key) => sessionStorage.setItem(key, "1"), "kanji-dash-title-v1");
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await expect(canvas(page)).toBeVisible();

  await page.getByRole("button", { name: "Camp", exact: true }).click();
  await expect(campPanel(page)).toBeVisible();
  await expect(page).toHaveURL(/panel=camp/);
  await expect(campPanel(page).getByText("Start at any level. Your next adventure uses N5.")).toBeVisible();
  await page.screenshot({ path: info.outputPath("camp.png") });
  await page.keyboard.press("Escape");
  await expect(campPanel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("button", { name: "Camp", exact: true }).click();
  await expect(campPanel(page)).toBeVisible();
  await page.goBack();
  await expect(campPanel(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Close checkpoint" }).click();
  const at = await canvas(page).evaluate((c: HTMLCanvasElement) => ({ x: Number(c.dataset["campX"]), y: Number(c.dataset["campY"]) }));
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect(campPanel(page)).toBeVisible();
});

test("camp counts the checkpoints earned across the whole journey", async ({ page }) => {
  await page.addInitScript(({ version, seals }) => {
    sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify({
      curriculumVersion: version, selectedLevel: "N5", clearedChapters: seals, gatesCleared: seals.length, unlockedChapters: [],
      progress: {}, coins: 50, runsCompleted: 3, streak: { count: 0, last: "" },
    }));
  }, { version: CURRICULUM_VERSION, seals: [LEVEL_CHAPTERS.N5[0]!] });
  await page.goto("./?panel=camp", { waitUntil: "domcontentloaded" });
  await expect(campPanel(page).getByLabel(`1 of ${JOURNEY_STOPS.length} checkpoints earned`, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Journey log", exact: true })).toHaveCount(0);
});

test("old camp, map and world addresses open the matching place on the map", async ({ page }) => {
  await page.addInitScript((key) => sessionStorage.setItem(key, "1"), "kanji-dash-title-v1");
  await page.goto("camp", { waitUntil: "domcontentloaded" });
  await expect(campPanel(page)).toBeVisible();
  await expect(page).toHaveURL(/\/\?panel=camp$/);
  await page.goto("map", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("world-map")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("world", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("world-map")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("every screen wears the game frame: washi paper ground and a labelled way back to the map", async ({ page }) => {
  for (const path of ["practice", "collection", "privacy", "run?gate=1"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("link", { name: "Map", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
    const lightness = await page.evaluate(() => {
      const [r, g, b] = getComputedStyle(document.querySelector(".game-screen") ?? document.body).backgroundColor.match(/[\d.]+/g)!.map(Number);
      return (r! + g! + b!) / 3;
    });
    expect(lightness, `${path} background`).toBeGreaterThan(230);
  }
});
