import { expect, type Page } from "@playwright/test";

export const TITLE_SEEN_KEY = "kanji-dash-title-v1";

export async function skipTitle(page: Page) {
  await page.addInitScript((key) => sessionStorage.setItem(key, "1"), TITLE_SEEN_KEY);
}

export const campPanel = (page: Page) => page.getByRole("dialog", { name: "Your camp" });

export async function openCamp(page: Page) {
  await page.goto("./?panel=camp", { waitUntil: "domcontentloaded" });
  await expect(campPanel(page)).toBeVisible();
}
