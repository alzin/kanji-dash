import { expect, test } from "@playwright/test";
import { completePreparation } from "./helpers/preparation";
import { VOICE_DIRECTORY } from "../src/lib/voice-clips";

test.beforeEach(async ({ page }) => {
  await page.route("**/audio/words/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript(() => {
    const log: { text: string; lang: string; voice: string }[] = [];
    (window as any).__speechLog = log;
    (window as any).__runSpeechLog = [] as string[];
    (window as any).__speechCancels = 0;
    Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: class {
      text: string;
      constructor(text: string) { this.text = text; }
    } });
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      getVoices: () => [{ lang: "en-US", name: "English" }, { lang: "ja-JP", name: "Japanese" }],
      speak: (u: SpeechSynthesisUtterance) => {
        if (!u.text.trim()) return;
        log.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? "" });
        if (document.querySelector('[aria-label="Kanji runner game"]')) (window as any).__runSpeechLog.push(u.text);
      },
      cancel: () => { (window as any).__speechCancels++; },
    } });
    (window as any).__random = Math.random;
    Math.random = () => 0.999;
  });
});

test("preparation speaks exact kana, replays, and respects saved mute", async ({ page }) => {
  await page.goto("run?mode=runner&gate=1");
  const reading = await page.getByTestId("study-reading").textContent();
  await expect.poll(() => page.evaluate(() => (window as any).__speechLog.at(-1))).toEqual({ text: reading, lang: "ja-JP", voice: "Japanese" });
  const count = await page.evaluate(() => (window as any).__speechLog.length);
  await page.getByRole("button", { name: "Replay Japanese pronunciation" }).click();
  expect(await page.evaluate(() => (window as any).__speechLog.length)).toBe(count + 1);
  const cancels = await page.evaluate(() => (window as any).__speechCancels);
  await page.getByRole("button", { name: "Mute Japanese voice", exact: true }).click();
  expect(await page.evaluate(() => (window as any).__speechCancels)).toBeGreaterThan(cancels);
  await expect(page.getByRole("button", { name: "Mute sounds", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("region", { name: "Words in this run" }).getByRole("button").nth(1).click();
  expect(await page.evaluate(() => (window as any).__speechLog.length)).toBe(count + 1);
  await page.reload();
  await expect(page.getByRole("button", { name: "Replay Japanese pronunciation" })).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__speechLog.length)).toBe(0);
  await expect(page.getByRole("button", { name: "Mute sounds", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Mute sounds", exact: true }).click();
  await page.getByRole("button", { name: "Unmute Japanese voice", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__speechLog.length)).toBe(1);
  await expect(page.getByRole("button", { name: "Unmute sounds", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("region", { name: "Words in this run" }).getByRole("button").nth(1).click();
  await expect.poll(() => page.evaluate(() => (window as any).__speechLog.length)).toBe(2);
  await page.reload();
  await expect(page.getByRole("button", { name: "Replay Japanese pronunciation" })).toBeEnabled();
  await expect.poll(() => page.evaluate(() => (window as any).__speechLog.length)).toBe(1);
  await expect(page.getByRole("button", { name: "Unmute sounds", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("the recorded clip reads the word, is fetched once, and keeps the device voice quiet", async ({ page }) => {
  const requested: string[] = [];
  await page.route("**/audio/words/**", (route) => {
    requested.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, contentType: "audio/mpeg", body: Buffer.from("mp3") });
  });
  await page.addInitScript(() => {
    (window as any).__played = [] as string[];
    Object.defineProperty(HTMLMediaElement.prototype, "src", { configurable: true,
      get(this: { __src?: string }) { return this.__src ?? ""; },
      set(this: { __src?: string }, value: string) { this.__src = value; } });
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!this.src.startsWith("data:")) {
        (window as any).__played.push(this.src);
        setTimeout(() => this.dispatchEvent(new Event("ended")), 50);
      }
      return Promise.resolve();
    };
  });
  await page.goto("run?mode=runner&gate=1");
  await expect.poll(() => page.evaluate(() => (window as any).__played.length)).toBe(1);
  expect(requested).toHaveLength(1);
  expect(requested[0]).toMatch(new RegExp(`/${VOICE_DIRECTORY}/[0-9a-f]{14}\\.mp3$`));
  await page.getByRole("button", { name: "Replay Japanese pronunciation" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__played.length)).toBe(2);
  expect(requested).toHaveLength(1);
  expect(await page.evaluate(() => (window as any).__speechLog)).toEqual([]);
});

test("a word without a clip is read by the device voice, without asking for the clip again", async ({ page }) => {
  let requests = 0;
  await page.route("**/audio/words/**", (route) => { requests++; return route.fulfill({ status: 404, body: "" }); });
  await page.goto("run?mode=runner&gate=1");
  const reading = await page.getByTestId("study-reading").textContent();
  await expect.poll(() => page.evaluate(() => (window as any).__speechLog.at(-1)?.text)).toBe(reading);
  const count = await page.evaluate(() => (window as any).__speechLog.length);
  await page.getByRole("button", { name: "Replay Japanese pronunciation" }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__speechLog.length)).toBe(count + 1);
  expect(requests).toBe(1);
});

test("Firefly optional word study speaks only on request and retains manual pronunciation", async ({ page }) => {
  await page.addInitScript(() => { Math.random = (window as any).__random; });
  await page.goto("run?mode=runner");
  await page.getByRole("button", { name: "Pause adventure" }).click();
  await page.getByRole("button", { name: "Leave this adventure" }).click();
  await page.getByRole("button", { name: /Meet the words first/ }).click();
  const study = page.getByRole("dialog", { name: "Words along the trail" });
  await expect(study).toBeVisible();
  const pronunciation = study.getByRole("button", { name: "Replay Japanese pronunciation" }).first();
  await expect(pronunciation).toBeEnabled();
  const spoken = () => page.evaluate(() => (window as any).__speechLog.length as number);
  const before = await spoken();
  await page.waitForTimeout(500);
  expect(await spoken()).toBe(before);
  await pronunciation.click();
  await expect.poll(spoken).toBe(before + 1);
  expect(await page.evaluate(() => (window as any).__speechLog.at(-1).lang)).toBe("ja-JP");
  await study.getByRole("button", { name: "Mute Japanese voice", exact: true }).first().click();
  await expect(pronunciation).toBeDisabled();
  await study.getByRole("button", { name: "Unmute Japanese voice", exact: true }).first().click();
  await expect(pronunciation).toBeEnabled();
  expect(await spoken()).toBe(before + 1);
  await pronunciation.click();
  await expect.poll(spoken).toBe(before + 2);
});

test("run speaks active gates and cancels speech on pause", async ({ page }) => {
  await page.clock.install();
  await page.goto("run?mode=runner&gate=1");
  await completePreparation(page, { advanceClock: true, pauseClock: true });
  await page.clock.runFor(500);
  await expect.poll(() => page.evaluate(() => (window as any).__runSpeechLog.length)).toBeGreaterThan(0);
  const cancels = await page.evaluate(() => (window as any).__speechCancels);
  await page.getByRole("button", { name: "Pause game", exact: true }).click();
  await expect(page.getByRole("button", { name: "Replay Japanese pronunciation" })).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__speechCancels)).toBeGreaterThan(cancels);
  const count = await page.evaluate(() => (window as any).__speechLog.length);
  await page.clock.fastForward(5000);
  expect(await page.evaluate(() => (window as any).__speechLog.length)).toBe(count);
  await page.getByRole("dialog", { name: "Run paused" }).getByRole("button", { name: "Resume the dash", exact: true }).click();
  await page.keyboard.press("ArrowUp");
  await page.clock.runFor(5000);
  expect(await page.evaluate(() => (window as any).__speechLog.length)).toBeGreaterThan(count + 1);
});
