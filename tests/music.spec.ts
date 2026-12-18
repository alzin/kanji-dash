import { test, expect, type Page } from "@playwright/test";
import { silenceSavePrompt } from "./helpers/savePrompt";

function installProbe() {
  const w = window as any;
  w.__musicProbe = { contexts: 0, starts: 0, active: 0, max: 0, gains: [] as number[], silent: 0 };
  const Native = w.AudioContext || w.webkitAudioContext;
  if (!Native) return;
  class ObservedContext extends Native {
    constructor() { super(); w.__musicProbe.contexts++; }
    createGain() {
      const gain = super.createGain(), set = gain.gain.setTargetAtTime.bind(gain.gain);
      gain.gain.setTargetAtTime = (...args: [number, number, number]) => { w.__musicProbe.gains.push(args[0]); return set(...args); };
      return gain;
    }
    createBufferSource() {
      const node = super.createBufferSource();
      const start = node.start.bind(node), stop = node.stop.bind(node);
      let tracked = false;
      const ended = () => { if (tracked) { tracked = false; w.__musicProbe.active--; } };
      node.addEventListener("ended", ended);
      node.start = (...args: number[]) => {
        if (node.buffer && node.buffer.duration < 1) {
          tracked = true; w.__musicProbe.starts++; w.__musicProbe.active++;
          w.__musicProbe.max = Math.max(w.__musicProbe.max, w.__musicProbe.active);
          if (!node.buffer.getChannelData(0).some((v: number) => Math.abs(v) > .01)) w.__musicProbe.silent++;
        }
        return start(...args);
      };
      node.stop = (...args: number[]) => { ended(); return stop(...args); };
      return node;
    }
  }
  w.AudioContext = ObservedContext; w.webkitAudioContext = ObservedContext;
  Object.defineProperty(window, "SpeechSynthesisUtterance", { configurable: true, value: class { constructor(public text: string) {} } });
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
    getVoices: () => [], speak: (speech: unknown) => { w.__lastSpeech = speech; }, cancel: () => {},
  } });
}
const probe = (page: Page) => page.evaluate(() => (window as any).__musicProbe as { contexts: number; starts: number; active: number; max: number; gains: number[]; silent: number });
const ready = (page: Page) => expect(page.getByRole("button", { name: "Pause adventure" })).toBeEnabled();
async function start(page: Page) {
  await page.goto("run?mode=runner");
  await ready(page);
  await page.locator(".ff-canvas").click();
}
const pause = (page: Page) => page.getByRole("button", { name: "Pause adventure" }).click();
const resume = (page: Page) => page.getByRole("button", { name: "Back to the trail" }).click();
test.beforeEach(async ({ page }) => {
  await silenceSavePrompt(page);
  await page.route("**/audio/words/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.addInitScript(installProbe);
});

test("the soundtrack plays from the landing page without opening a game", async ({ page }) => {
  test.skip(!await page.evaluate(() => "AudioContext" in window || "webkitAudioContext" in window), "Windows Playwright WebKit has no Web Audio implementation; graceful fallback is tested separately.");
  await page.goto("./");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(20);
  expect((await probe(page)).contexts).toBe(1); expect((await probe(page)).silent).toBe(0);
  expect((await probe(page)).max).toBeLessThanOrEqual(32);
});

test("music carries into Firefly Rescue and survives pause without extra contexts", async ({ page }) => {
  test.skip(!await page.evaluate(() => "AudioContext" in window || "webkitAudioContext" in window), "Windows Playwright WebKit has no Web Audio implementation; graceful fallback is tested separately.");
  await start(page);
  await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(0);
  await pause(page);
  await expect.poll(async () => (await probe(page)).active).toBe(0);
  const paused = (await probe(page)).starts;
  await page.waitForTimeout(400); expect((await probe(page)).starts).toBe(paused);
  await resume(page);
  await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(paused);
  expect((await probe(page)).contexts).toBe(1); expect((await probe(page)).silent).toBe(0);
  expect((await probe(page)).max).toBeLessThanOrEqual(32);
  await pause(page);
  await page.getByRole("button", { name: "Leave · back to the map" }).click();
  const left = (await probe(page)).starts;
  await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(left + 10);
  expect((await probe(page)).contexts).toBe(1);
});

test("music mute persists separately from effects and master mute silences both", async ({ page }) => {
  test.skip(!await page.evaluate(() => "AudioContext" in window || "webkitAudioContext" in window), "Windows Playwright WebKit has no Web Audio implementation; graceful fallback is tested separately.");
  await start(page); await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(0);
  await pause(page);
  await page.getByRole("button", { name: "Mute background music" }).click();
  await expect(page.getByRole("button", { name: "Mute sounds", exact: true })).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("kanji-dash-music"))).toBe("off");
  await resume(page); await expect.poll(async () => (await probe(page)).active).toBe(0);
  await page.reload();
  await ready(page);
  await pause(page);
  await expect(page.getByRole("button", { name: "Enable background music" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Enable background music" }).click();
  await resume(page); await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(0);
  await pause(page); await page.getByRole("button", { name: "Mute sounds", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mute background music" })).toHaveAttribute("aria-pressed", "false");
  await resume(page); await expect.poll(async () => (await probe(page)).active).toBe(0);
  await pause(page); await page.getByRole("button", { name: "Unmute sounds", exact: true }).click();
  await resume(page); await expect.poll(async () => (await probe(page)).active).toBeGreaterThan(0);
  expect((await probe(page)).contexts).toBe(1);
});

test("a hidden page stops the soundtrack and waits for the player to resume", async ({ page }) => {
  test.skip(!await page.evaluate(() => "AudioContext" in window || "webkitAudioContext" in window), "Windows Playwright WebKit has no Web Audio implementation; graceful fallback is tested separately.");
  await start(page); await expect.poll(async () => (await probe(page)).starts).toBeGreaterThan(0);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(async () => (await probe(page)).active).toBe(0);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(page.getByRole("dialog", { name: "Adventure paused" })).toBeVisible();
  await resume(page); await expect.poll(async () => (await probe(page)).active).toBeGreaterThan(0);
});

test("an unsupported audio device still offers a playable adventure and saved music controls", async ({ page }) => {
  await page.addInitScript(() => { delete (window as any).AudioContext; delete (window as any).webkitAudioContext; });
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await start(page); await expect(page.locator(".ff-canvas canvas[data-ready]")).toBeVisible();
  await pause(page); await page.getByRole("button", { name: "Mute background music" }).click();
  await page.reload(); await ready(page);
  await pause(page); await expect(page.getByRole("button", { name: "Enable background music" })).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
