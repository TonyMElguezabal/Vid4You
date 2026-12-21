import { expect, test, type Page } from "@playwright/test";

// watch-scene-clips (JOS-281) — a scene's clip plays on its card as soon as it is stored, with Play, Pause and Stop, and
// nothing is downloaded before Play. Real playback, on the stubbed backend (playwright.config.ts). The stub voice always
// gives 1 s of audio, so a stubbed session has one scene: "one clip at a time" and "one open scene at a time" are covered
// by the component tests.
// polish-scene-and-admin-ui — one Play/Pause button; Stop only once away from the start, and it reloads the clip to show
// its poster again; the opened scene shows one picture.

const SCRIPT = "The harbor wakes before the sun, and the first boats slide out past the stone wall.";

async function startSession(page: Page): Promise<void> {
  await page.goto("/");
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await notNow.click();
    await expect(notNow).toBeHidden();
  }
  const form = page.getByRole("form", { name: "Start a project" });
  // The consent dialog can open after the check above (seen on a slow start); while it is open the form takes no input.
  // So the dialog is dismissed and the fill retried until it holds.
  await expect(async () => {
    if (await notNow.isVisible()) await notNow.click();
    await form.getByLabel("Title").fill("Clip player E2E");
    await form.getByLabel("Script").fill(SCRIPT);
    await form.getByLabel("Language").selectOption("en");
    await expect(form.getByLabel("Title")).toHaveValue("Clip player E2E");
    await expect(form.getByLabel("Script")).toHaveValue(SCRIPT);
  }).toPass();
  await form.getByRole("button", { name: "Start project" }).click();
}

const clip = (page: Page) => page.getByLabel("Scene 1 clip", { exact: true });
const currentTime = (page: Page) => clip(page).evaluate((video: HTMLVideoElement) => video.currentTime);
const isPaused = (page: Page) => clip(page).evaluate((video: HTMLVideoElement) => video.paused);

test("a stored clip plays on its scene card with Play, Pause and Stop", async ({ page }) => {
  // Counts load() calls: Stop reloads the clip, which is what brings its poster back.
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.load;
    (window as unknown as { mediaLoads: number }).mediaLoads = 0;
    HTMLMediaElement.prototype.load = function (this: HTMLMediaElement) {
      (window as unknown as { mediaLoads: number }).mediaLoads += 1;
      original.call(this);
    };
  });
  const clipRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/scenes\/[^/]+\/clip/.test(request.url())) clipRequests.push(request.url());
  });
  await startSession(page);

  const play = page.getByRole("button", { name: "Play scene 1 clip" });
  const pause = page.getByRole("button", { name: "Pause scene 1 clip" });
  const stop = page.getByRole("button", { name: "Stop scene 1 clip" });
  await expect(play).toBeVisible({ timeout: 60_000 });
  // On the collapsed card, and nothing downloaded before Play.
  await expect(page.getByRole("button", { name: "View scene 1 details" })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Scene 1 clip", { exact: true })).toHaveAttribute("preload", "none");
  await expect(pause).toHaveCount(0);
  await expect(stop).toHaveCount(0);
  expect(clipRequests).toEqual([]);

  // Play, then Pause keeps the position; Stop stays once away from the start.
  await play.click();
  await expect(pause).toBeVisible();
  await expect(stop).toBeVisible();
  await expect.poll(() => currentTime(page), { timeout: 20_000 }).toBeGreaterThan(0.5);
  expect(clipRequests.length).toBeGreaterThan(0);
  await pause.click();
  await expect(play).toBeVisible();
  await expect(stop).toBeVisible();
  const pausedAt = await currentTime(page);
  expect(pausedAt).toBeGreaterThan(0);
  expect(await isPaused(page)).toBe(true);
  await page.waitForTimeout(500);
  expect(await currentTime(page)).toBe(pausedAt);

  // Play resumes from there; Stop returns to the start.
  await play.click();
  await expect(pause).toBeVisible();
  await expect.poll(() => currentTime(page), { timeout: 20_000 }).toBeGreaterThan(pausedAt);
  const loadsBeforeStop = await page.evaluate(() => (window as unknown as { mediaLoads: number }).mediaLoads);
  await stop.click();
  await expect(play).toBeFocused();
  await expect(stop).toHaveCount(0);
  await expect(pause).toHaveCount(0);
  expect(await currentTime(page)).toBe(0);
  expect(await isPaused(page)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { mediaLoads: number }).mediaLoads)).toBe(loadsBeforeStop + 1);
  await expect(page.getByText("Scene 1 clip could not be played.")).toHaveCount(0);

  // Play after Stop starts from the beginning.
  await play.click();
  await expect(pause).toBeVisible();
  await expect.poll(() => currentTime(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await pause.click();

  // The opened scene shows one picture: the clip, whose poster is the image.
  // open-scene-from-card — the User opens the details by clicking the card; its toggle is visually hidden.
  await page.getByRole("listitem", { name: "Scene 1" }).locator(".scene-body").click({ position: { x: 20, y: 20 } });
  const card = page.getByRole("listitem", { name: "Scene 1" });
  await expect(card.getByLabel("Scene 1 clip", { exact: true })).toHaveCount(1);
  await expect(card.getByRole("img", { name: "Scene 1 image" })).toHaveCount(0);
  await expect(card.getByLabel("Scene 1 clip", { exact: true })).toHaveAttribute("poster", /\/scenes\/[^/]+\/image/);
});
