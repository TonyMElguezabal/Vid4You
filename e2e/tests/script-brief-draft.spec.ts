import { expect, test } from "@playwright/test";
import { WORKFLOW_SCRIPT } from "../../backend/test/workflowServer.ts";

// script-brief-draft (JOS-285) — the optional brief above the script box, with the writer stubbed
// (`USE_STUB_SCRIPT_WRITER=success`, see playwright.config.ts): no provider request is made.

async function openForm(page: import("@playwright/test").Page) {
  await page.goto("/");
  // The first visit asks about telemetry in a dialog that opens a moment after load and blocks the form behind it,
  // so wait for it (isVisible does not wait) and answer "Not now".
  const notNow = page.getByRole("button", { name: "Not now" });
  await notNow.waitFor({ timeout: 5_000 }).then(() => notNow.click()).catch(() => undefined);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return page.getByRole("form", { name: "Start a project" });
}

test("a brief writes a draft, which can be edited, replaced with a confirmation, and started as a project", async ({ page }) => {
  const form = await openForm(page);
  await form.getByLabel("Title").fill("Retiring early");
  await form.getByLabel("Language").selectOption("en");
  await form.getByLabel("Topic").fill("People who lose purpose after retiring");
  await form.getByRole("checkbox", { name: "calm teacher" }).check();
  await form.getByRole("checkbox", { name: "humorous" }).check();
  await expect(form.getByText(/uses the AI writer and costs money/)).toBeVisible();

  await form.getByRole("button", { name: "Write draft" }).click();
  const script = form.getByLabel("Script");
  await expect(script).toHaveValue(/What if the day you finally retire/);
  await expect(form.getByText(/Estimated video duration/)).toBeVisible();

  // Edit it, then ask again: the first click only asks for confirmation.
  await script.fill("My edited script.");
  await form.getByRole("button", { name: "Write draft" }).click();
  await expect(script).toHaveValue("My edited script.");
  await form.getByRole("button", { name: /Replace the script/ }).click();
  await expect(script).toHaveValue(/What if the day you finally retire/);

  await form.getByRole("button", { name: "Start project" }).click();
  await expect(page.getByRole("group", { name: "Pipeline progress" })).toBeVisible({ timeout: 30_000 });
});

test("a pasted script starts a project with no brief", async ({ page }) => {
  const form = await openForm(page);
  await form.getByLabel("Title").fill("Pasted");
  await form.getByLabel("Script").fill(WORKFLOW_SCRIPT);
  await form.getByLabel("Language").selectOption("en");

  await form.getByRole("button", { name: "Start project" }).click();

  await expect(page.getByRole("group", { name: "Pipeline progress" })).toBeVisible({ timeout: 30_000 });
});
