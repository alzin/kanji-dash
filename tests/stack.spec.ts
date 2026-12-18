import { test, expect, type Page } from "@playwright/test";
import { silenceSavePrompt } from "./helpers/savePrompt";
import { regionSteps, typeSeal } from "./helpers/seal";
import { allKanji, CURRICULUM_VERSION, kanjiOfChapter } from "../src/data";
import type { StackState } from "../src/components/game/stack-math";

async function state(page: Page): Promise<StackState | null> {
  return page.evaluate(() => (window as any).__kanjiDashStack?.() ?? null);
}

export async function startSheet(page: Page, url = "run", saved?: unknown) {
  await page.clock.install(); await silenceSavePrompt(page);
  await page.addInitScript(() => { let seed = 7919; Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; });
  if (saved) await page.addInitScript((s) => sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify(s)), saved);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const learn = page.getByRole("heading", { name: /^Meet (your new|this region’s) words$/ });
  await expect(learn.or(page.getByTestId("stack-game"))).toBeVisible();
  if (await learn.isVisible()) {
    const buttons = page.getByRole("region", { name: "Words in this run" }).getByRole("button");
    for (let i = 0; i < await buttons.count(); i++) await buttons.nth(i).click();
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
    await page.getByRole("button", { name: "Start stacking" }).click();
  } else await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await expect(page.getByTestId("stack-game")).toBeVisible();
  await expect.poll(async () => { await page.clock.runFor(100); return await page.locator(".river-canvas canvas[data-ready]").count(); }).toBe(1);
  await expect.poll(async () => !!(await state(page))?.current).toBe(true);
}

async function returningPlayer(page: Page) {
  await page.addInitScript(() => localStorage.setItem("kanji-dash-hints-v1", JSON.stringify(["stack-first-stone", "tour-map", "tour-learn", "tour-stack", "tour-firefly", "tour-seal"])));
}

export function winningColumn(s: StackState): number {
  const p = s.current!;
  for (let c = 0; c < s.cols; c++) {
    const top = s.board.findIndex((row) => row[c] !== null), row = top < 0 ? s.rows - 1 : top - 1;
    if (row < 0 || p.y > row) continue;
    if ([[row + 1, c], [row, c - 1], [row, c + 1]].some(([r, col]) => s.board[r!]?.[col!]?.id === p.target)) return c;
  }
  return -1;
}

export async function clearSheet(page: Page) {
  await expect.poll(async () => { await page.clock.runFor(50); return await page.locator(".river-canvas canvas[data-ready]").count(); }).toBe(1);
  let correct = 0;
  for (let i = 0; i < 60; i++) {
    const s = await state(page); if (!s || s.done) return correct;
    if (!s.current) { await page.clock.fastForward(500); continue; }
    const col = winningColumn(s); expect(col, JSON.stringify({ current: s.current, queue: s.queue, board: s.board })).toBeGreaterThanOrEqual(0);
    await page.keyboard.press(String(col + 1));
    await page.keyboard.press(String(col + 1));
    correct++;
    await page.clock.fastForward(500);
  }
  throw new Error("Sheet did not finish");
}

const reviewSave = () => ({ curriculumVersion: CURRICULUM_VERSION, unlockedChapters: [1, 13, 14], selectedLevel: "N5", clearedChapters: [], progress: Object.fromEntries(allKanji.map((k, i) => [k.c, { mastery: 2, ivl: 1, due: i < 12 ? 1 : 8_000_000_000_000, ease: 2.5, correct: 0, wrong: 0 }])), streak: { count: 0, last: "" } });

test("S drops stones with either letter case", async ({ page }) => {
  await startSheet(page);
  for (const key of ["s", "S"]) {
    const before = (await state(page))!;
    const column = winningColumn(before);
    expect(column).toBeGreaterThanOrEqual(0);
    await page.keyboard.press(String(column + 1));
    await page.keyboard.press(key);
    await expect(page.getByTestId("stack-feedback")).toBeVisible();
    expect((await state(page))!.current).toBeNull();
    await page.clock.runFor(600);
    await expect.poll(async () => (await state(page))?.current?.target).not.toBe(before.current!.target);
  }
});

test("daily stack is the default, new words skip recall, and a sheet saves exact rewards once", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await startSheet(page);
  const correct = await clearSheet(page);
  await expect(page.getByRole("heading", { name: "Today’s sheets complete" })).toBeVisible();
  await expect(page.getByTestId("result-correct")).toHaveText(String(correct));
  await expect(page.getByTestId("result-missed")).toHaveText("0");
  const read = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));
  const saved = await read();
  expect(saved.runsCompleted).toBe(1); expect(saved.coins).toBe(correct * 3);
  expect(Object.values(saved.progress).reduce((sum: number, p: any) => sum + p.correct, 0)).toBe(correct);
  expect(saved.stack.sheetsCleared).toBe(1); expect(saved.stack.lastSealDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.clock.fastForward(60000); expect(await read()).toEqual(saved);
});

test("two sheets chain, pause/blur freeze time, and the controls fit at 320px offline fonts", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/fonts.googleapis.com/**", (route) => route.abort());
  await page.route("**/fonts.gstatic.com/**", (route) => route.abort());
  await startSheet(page, "run?mode=stack", reviewSave());
  const before = await state(page);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.clock.fastForward(100000);
  expect(await state(page)).toEqual(before);
  await page.getByRole("button", { name: "Resume sheet" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of [page.getByTestId("stack-drop"), page.getByRole("button", { name: "Pause game", exact: true })]) { const b = await control.boundingBox(); expect(b!.width).toBeGreaterThanOrEqual(44); expect(b!.height).toBeGreaterThanOrEqual(44); }
  await clearSheet(page);
  await expect(page.getByRole("heading", { name: "Sheet cleared", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next sheet", exact: true }).click();
  await clearSheet(page);
  await expect(page.getByTestId("stack-results")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!).runsCompleted)).toBe(2);
});

test("misses correct in place and retry grading is bounded", async ({ page }) => {
  await startSheet(page);
  expect(await page.evaluate(() => sessionStorage.getItem("kanji-dash-guest-v1"))).toBeNull();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("stack-feedback")).toContainText("·");
  await expect(page.getByRole("button", { name: "Keep running" })).toHaveCount(0);
  const ink = (await state(page))!; expect(ink.phase).toBe("ink");
  await page.clock.fastForward(1200);
  await clearSheet(page);
  await expect(page.getByTestId("result-missed")).toHaveText("1");
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));
  expect(Object.values(saved.progress).reduce((sum: number, p: any) => sum + p.wrong, 0)).toBe(1);
  expect(saved.stack.quests.redeems).toBeGreaterThanOrEqual(1);
});

const read = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));

test("a checkpoint learns and stacks every region word, saves each step, then continues into Firefly Rescue", async ({ page, browserName }) => {
  test.slow(browserName === "webkit", "Stacks every word of a region");
  await startSheet(page, "run?gate=1");
  expect((await read(page)).checkpointSteps).toEqual(regionSteps([1]));
  await clearSheet(page);
  while (await page.getByRole("button", { name: "Next sheet", exact: true }).isVisible()) { await page.getByRole("button", { name: "Next sheet", exact: true }).click(); await clearSheet(page); }
  await expect(page.getByRole("heading", { name: "Stack & recall complete" })).toBeVisible();
  const words = kanjiOfChapter(1).reduce((n, k) => n + k.vocab.length, 0);
  await expect(page.getByText(`${words} / ${words} words cleared`, { exact: true })).toBeVisible();
  const stacked = await read(page);
  expect(stacked.checkpointSteps).toEqual(regionSteps([1], [1]));
  expect(stacked.gatesCleared).toBe(0);
  expect(Object.keys(stacked.progress).sort()).toEqual(kanjiOfChapter(1).map((k) => k.c).sort());
  await page.getByRole("button", { name: "Continue to Firefly Rescue" }).click();
  await expect(page.getByTestId("firefly-adventure")).toBeVisible();
  await page.clock.resume();
  await page.goto("map", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: "Continue · Firefly Rescue" })).toHaveAttribute("href", /gate=1/);
  await expect(page.getByRole("link", { name: "Lantern Dash →" })).toHaveCount(0);
  await page.getByRole("link", { name: "Continue · Firefly Rescue" }).click();
  await expect(page.getByTestId("firefly-adventure")).toBeVisible();
});

test("after the rescue, the typed seal stamps the region and clears its steps", async ({ page }) => {
  await silenceSavePrompt(page);
  await page.addInitScript((s) => sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify(s)), { curriculumVersion: CURRICULUM_VERSION, unlockedChapters: [], selectedLevel: "N5", clearedChapters: [], progress: {}, streak: { count: 0, last: "" }, checkpointSteps: regionSteps([1], [1], [1]) });
  await page.goto("map", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Earn your seal" }).click();
  await typeSeal(page);
  await expect(page.getByRole("heading", { name: "Checkpoint cleared!", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Prepare next region" })).toHaveAttribute("href", /gate=13/);
  const saved = await read(page);
  expect(saved.coins).toBe(50); expect(saved.clearedChapters).toEqual([1]); expect(saved.stack.quests.typed).toBe(1);
  expect(saved.checkpointSteps).toEqual(regionSteps([]));
  await page.getByRole("link", { name: "Prepare next region" }).click();
  await expect(page.getByRole("heading", { name: "Meet this region’s words" })).toBeVisible();
});

test("a failed typed seal reopens Firefly Rescue before the next attempt", async ({ page }) => {
  await silenceSavePrompt(page);
  await page.addInitScript((s) => sessionStorage.setItem("kanji-dash-guest-v1", JSON.stringify(s)), { curriculumVersion: CURRICULUM_VERSION, unlockedChapters: [], selectedLevel: "N5", clearedChapters: [], progress: {}, streak: { count: 0, last: "" }, checkpointSteps: regionSteps([1], [1], [1]) });
  await page.goto("run?gate=1", { waitUntil: "domcontentloaded" });
  await typeSeal(page, (i) => i === 0);
  await expect(page.getByRole("heading", { name: "Keep practising your seal" })).toBeVisible();
  const saved = await read(page);
  expect(saved.clearedChapters).toEqual([]); expect(saved.coins).toBe(0);
  expect(saved.checkpointSteps).toEqual(regionSteps([1], [1]));
  await page.getByRole("button", { name: "Back to Firefly Rescue" }).click();
  await expect(page.getByTestId("firefly-adventure")).toBeVisible();
});

test("fluency is optional and a miss cannot move a not-due review", async ({ page }) => {
  const saved = reviewSave();
  for (const p of Object.values(saved.progress)) p.due = 8_000_000_000_000;
  await startSheet(page, "run?practice=fluency", saved);
  await page.keyboard.press("Space"); await page.clock.fastForward(1200); await clearSheet(page);
  await expect(page.getByTestId("stack-results")).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));
  for (const [c, p] of Object.entries(saved.progress)) expect(after.progress[c]).toMatchObject({ due: p.due, ivl: p.ivl, ease: p.ease, mastery: p.mastery });
  expect(after.stack.bestSprintMs).toBeGreaterThan(0);
});

test("marathon raises ink and ends cleanly on top-out under one long fake-clock frame", async ({ page }) => {
  const saved = reviewSave();
  for (const p of Object.values(saved.progress)) p.due = 8_000_000_000_000;
  await returningPlayer(page);
  await startSheet(page, "run?practice=marathon", saved);
  await page.clock.fastForward(300000);
  await expect(page.getByRole("heading", { name: "Sheet filled" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry sheet" })).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));
  expect(after.runsCompleted).toBe(1); expect(after.stack.playMs).toBeLessThan(300000);
});

test("retry keeps the failed sheet even after its cards have been graded", async ({ page }) => {
  await returningPlayer(page);
  await startSheet(page);
  const original = (await state(page))!.words.map((w) => w.q.vocab.w);
  await page.clock.fastForward(300000);
  await page.getByRole("button", { name: "Retry sheet", exact: true }).click();
  expect((await state(page))!.words.map((w) => w.q.vocab.w)).toEqual(original);
  await clearSheet(page);
  await expect(page.getByTestId("stack-results")).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("kanji-dash-guest-v1")!));
  expect(saved.runsCompleted).toBe(2); expect(saved.stack.sheetsCleared).toBe(1);
});

test("a first-time player's first stone waits, its partner is named, and stones fall only after two matches", async ({ page }) => {
  await startSheet(page);
  const coach = page.getByTestId("stack-coach");
  await expect(coach).toContainText("is glowing. Tap that lane twice");
  const waiting = (await state(page))!.current!;
  await page.clock.fastForward(20000);
  const still = (await state(page))!;
  expect(still.current!.y).toBe(waiting.y);
  expect(still.done).toBe(false);
  for (const expected of ["Partners can sit below or beside", "From now on the stones fall by themselves"]) {
    const column = winningColumn((await state(page))!);
    await page.keyboard.press(String(column + 1));
    await page.keyboard.press(String(column + 1));
    await page.clock.runFor(600);
    await expect(coach).toContainText(expected);
  }
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kanji-dash-hints-v1")!))).toContain("stack-first-stone");
  const falling = (await state(page))!.current!;
  await page.clock.runFor(3000);
  expect((await state(page))!.current!.y).not.toBe(falling.y);
});

test("the help button opens the rules without leaving the sheet", async ({ page }) => {
  await returningPlayer(page);
  await startSheet(page);
  await page.getByTestId("stack-help").click();
  const help = page.getByRole("dialog", { name: "How to play river stones" });
  await expect(help.getByRole("heading", { name: "Each word has a partner." })).toBeVisible();
  await help.getByRole("button", { name: "Back to the stones" }).click();
  await expect(help).toBeHidden();
  await expect(page.getByTestId("stack-game")).toBeVisible();
});
