import { expect, test } from "@playwright/test";

test("an article prerenders its content, quiz and schema, and its quiz can be answered", async ({ page }) => {
  await page.goto("learn/jlpt-n5-kanji");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("JLPT N5 Kanji List: All 96 Kanji With Readings");
  const types = await page.locator('script[type="application/ld+json"]').evaluateAll((nodes) => nodes.map((n) => JSON.parse(n.textContent ?? "{}")["@type"]));
  expect(types).toEqual(expect.arrayContaining(["BlogPosting", "BreadcrumbList", "FAQPage", "Quiz"]));
  await expect(page.locator(".article-table table:has(caption) tbody tr")).toHaveCount(96);

  const quiz = page.locator(".learn-quiz");
  await quiz.getByRole("button", { name: /やま/ }).click();
  await expect(quiz.getByText("Correct!")).toBeVisible();
  await quiz.getByRole("button", { name: /もくようび/ }).click();
  await expect(quiz.getByText("Not quite.")).toBeVisible();
  await expect(quiz.getByText("2 of 4 answered.")).toBeVisible();
});

test("internal article links navigate inside the app to topic pages", async ({ page }) => {
  await page.goto("learn/jlpt-n5-kanji");
  await page.locator('a[data-href="/learn/how-to-learn-kanji"]').click();
  await expect(page).toHaveURL(/\/learn\/how-to-learn-kanji$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How to Learn Kanji That Stick: A Beginner's Method");
  await page.getByRole("link", { name: "Guides" }).first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Learn kanji, pass the JLPT");
  await expect(page.getByRole("link", { name: /JLPT N5 kanji/ }).first()).toBeVisible();
});

test("the play block opens the first region of its road", async ({ page }) => {
  await page.goto("learn/jlpt-n5-kanji");
  await page.getByRole("link", { name: "Play this region" }).click();
  await expect(page).toHaveURL(/\/run\?gate=1$/);
});

test("a kanji page shows game data for any kanji in the curriculum", async ({ page }) => {
  await page.goto(`kanji/${encodeURIComponent("水")}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("water");
  await expect(page.getByText("A stream splitting into droplets")).toBeVisible();
});
