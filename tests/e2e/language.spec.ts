import { expect, test } from "@playwright/test";
import { messages } from "@/messages";
import { createHousehold } from "./household";

// Without one, the login leads to the setup.
test.beforeEach(async () => void (await createHousehold()));

test("the language can be changed while a form is being filled in", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel(messages.en.fields.email).fill("anna@example.ch");
  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.getByRole("heading", { name: messages.es.login.title })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page).toHaveTitle("Iniciar sesión – Tellerwoche");
  await expect(page.getByLabel(messages.es.fields.email)).toHaveValue("anna@example.ch");

  await page.reload();
  await expect(page.getByRole("button", { name: "Español" })).toHaveAttribute("aria-current", "true");
});

test("a language can be chosen without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: "Deutsch" }).click();
  await expect(page.getByRole("heading", { name: messages["de-CH"].login.title })).toBeVisible();
  await context.close();
});
