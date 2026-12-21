import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// anthropic-reasoning-provider (JOS-286), task 8.1 — an Administrator adds a Claude profile on /admin, sees its key
// stored and the connection test offered. Nothing here reaches a real provider.
const PASSWORD = "e2e-admin-password";

test("an Administrator adds a Claude reasoning provider, and sees its key stored", async ({ page }) => {
  writeFileSync(join(process.env.E2E_SCRATCH!, "secrets.json"), JSON.stringify({ ADMIN_PASSWORD: PASSWORD }));
  await page.goto("/admin");
  const notNow = page.getByRole("button", { name: "Not now" });
  await notNow.waitFor({ timeout: 3000 }).then(() => notNow.click(), () => undefined);

  await page.locator("#admin-password").fill(PASSWORD);
  await page.getByRole("button", { name: /unlock|continue|sign in|enter/i }).click();

  await page.getByRole("tab", { name: "Providers" }).click();
  const reasoning = page.getByRole("group", { name: "Reasoning providers" });
  await reasoning.getByRole("button", { name: "Add reasoning provider" }).click();
  await page.getByLabel("Provider type").selectOption({ label: "Anthropic" });
  await page.getByLabel("Name").fill("Claude Sonnet");
  await page.getByLabel("Model").fill("claude-sonnet-5-5");
  await page.getByLabel("API key").fill("sk-ant-e2e-0000000000");
  await page.getByRole("button", { name: "Save", exact: true }).click();

  const row = reasoning.getByRole("listitem", { name: "Claude Sonnet provider" });
  await expect(row).toContainText("Key stored (…0000)");

  // Activation is not exercised here: the E2E backend installs a fixed stub reasoning registry (USE_STUB_*), so the
  // selector offers one provider. It is covered by anthropic-reasoning-type.test.ts and the curl test (step 7).
  await row.getByLabel("More actions for Claude Sonnet").click();
  await expect(page.getByRole("button", { name: "Test connection Claude Sonnet" })).toBeVisible();
});
