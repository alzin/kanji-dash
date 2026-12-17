import { expect, test, type Page } from "@playwright/test";
import { allKanji, kanjiOfChapter } from "../src/data/n5";
import { CHAPTER_COUNT } from "../src/data";
import { skipTitle } from "./helpers/hub";

type Progress = { mastery: number; ivl: number; ease: number; due: number; correct: number; wrong: number };

function progress(mastery: number, due = Date.now() + 86_400_000): Progress {
  return { mastery, ivl: mastery === 3 ? 21 : 1, ease: 2.5, due, correct: 4, wrong: 1 };
}

async function seedSave(page: Page, cards: Record<string, Progress>, clearedChapters: number[] = []) {
  await page.addInitScript((save) => {
    sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify(save));
  }, {
    progress: cards,
    curriculumVersion: 2,
    streak: { count: 0, last: "" },
    coins: 37,
    runsCompleted: 4,
    gatesCleared: clearedChapters.length,
    clearedChapters,
  });
}

test("keeps due reviews, partial mastery, and exact checkpoint seals consistent across screens", async ({ page }) => {
  const cards = Object.fromEntries(kanjiOfChapter(1).map((kanji) => [kanji.c, progress(2)]));
  cards["六"] = progress(3, Date.now() - 1_000);
  await seedSave(page, cards, [3]);
  await page.goto("camp", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("1 word is due for review.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("mastery-summary")).toHaveText("1/96 mastered · 5% mastery progress");
  await expect(page.getByTestId("mastery-summary")).toBeVisible();
  await expect(page.getByTestId("stat-runs")).toHaveText("4");

  await skipTitle(page);
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("combobox", { name: "Road" }).getByRole("option", { name: "N5 · 1/19 seals" })).toHaveCount(1);
  const first = page.getByRole("region", { name: "The First Five checkpoint" });
  await first.getByRole("button", { name: "Show checkpoint details" }).click();
  await expect(first.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "67");
  await expect(first.getByText("印 Seal stamped")).toHaveCount(0);
  await expect(first.getByRole("link", { name: "Prepare checkpoint" })).toBeVisible();

  await page.goto("collection", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("status")).toHaveText(`${allKanji.length} kanji · All regions`);
  await page.getByRole("button", { name: "一 — one · Reviewing", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("Seen 5× · 4 correct · 1 missed", { exact: true })).toBeVisible();
});

test("does not display 100% before every kanji is mastered", async ({ page }) => {
  const cards = Object.fromEntries(allKanji.map((kanji) => [kanji.c, progress(3)]));
  cards[allKanji[0]!.c] = progress(2);
  await seedSave(page, cards);
  await page.goto("camp", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("mastery-summary")).toHaveText("95/96 mastered · 99% mastery progress");
  await expect(page.getByTestId("mastery-summary")).toBeVisible();
  await expect(page.getByText("No reviews due right now.", { exact: true })).toBeVisible();
});

test("offers a replayable adventure when all eligible kanji are waiting for their review date", async ({ page }) => {
  const cards = Object.fromEntries(kanjiOfChapter(1).map((kanji) => [kanji.c, progress(1)]));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await seedSave(page, cards);
  await page.goto("camp", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("No reviews due right now.", { exact: true })).toBeVisible();
  await page.goto("run?mode=runner", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("firefly-adventure")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause adventure" })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Ready for your checkpoint" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("ignores checkpoint numbers outside the integer chapter range", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const gate of ["1.5", "0", String(CHAPTER_COUNT + 1), "-1"]) {
    await page.goto(`run?mode=runner&gate=${gate}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("firefly-adventure")).toBeVisible();
    await expect(page.getByRole("button", { name: "Pause adventure" })).toBeEnabled();
  }
  expect(errors).toEqual([]);
});

test("refreshes due reviews over time while guest progress stays isolated to its tab", async ({ page, context }) => {
  const start = new Date("2026-09-06T03:00:00Z");
  await page.clock.install({ time: start });
  await seedSave(page, { "一": progress(1, start.getTime() + 60_000) });
  await page.goto("camp", { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("stat-mon")).toHaveText("37");
  await expect(page.getByText("1 word is due for review.", { exact: true })).toHaveCount(0);
  await page.clock.runFor(61_000);
  await expect(page.getByText("1 word is due for review.", { exact: true })).toBeVisible();

  const other = await context.newPage();
  await other.goto("camp", { waitUntil: "domcontentloaded" });
  await expect(other.getByTestId("stat-runs")).toHaveText("0");
  await expect(other.getByTestId("mastery-summary")).toHaveText("0/96 mastered · 0% mastery progress");
  await other.evaluate(() => {
    sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify({
      coins: 123,
      runsCompleted: 9,
      progress: { 一: { mastery: 3, ivl: 21, ease: 2.5, due: 0, correct: 4, wrong: 1 } },
    }));
  });
  await other.reload({ waitUntil: "domcontentloaded" });
  await expect(other.getByTestId("stat-mon")).toHaveText("123");
  await expect(other.getByTestId("stat-runs")).toHaveText("9");
  await expect(other.getByTestId("mastery-summary")).toHaveText("1/96 mastered · 1% mastery progress");
  await expect(page.getByTestId("stat-mon")).toHaveText("37");
  await expect(page.getByTestId("stat-runs")).toHaveText("4");
  await expect(page.getByTestId("mastery-summary")).toHaveText("0/96 mastered · 0% mastery progress");
  await expect(page.getByTestId("mastery-summary")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("kanji-dash-v1"))).toBeNull();
  await other.close();
});
