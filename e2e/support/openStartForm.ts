import { expect, type Page } from "@playwright/test";

/**
 * e2e-consent-dialog-race — opens the page and returns the start form once the telemetry question is answered.
 * The dialog opens a moment after load (later under parallel workers) and blocks the form behind it, so wait for it:
 * `isVisible` does not wait. When it never opens (an answered consent), the 5 s wait ends and the form is used as it is.
 */
export async function openStartForm(page: Page) {
  await page.goto("/");
  const notNow = page.getByRole("button", { name: "Not now" });
  await notNow.waitFor({ timeout: 5_000 }).then(() => notNow.click()).catch(() => undefined);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return page.getByRole("form", { name: "Start a project" });
}
