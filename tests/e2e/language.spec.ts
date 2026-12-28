import { expect, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { createHousehold, signIn } from "./household";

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

test("a new name leaves the language alone that was chosen before signing in, and the browser counts again on request", async ({ page }) => {
  const [en, es] = [messages.en, messages.es];
  await page.goto("/login");
  await page.getByRole("button", { name: "Español" }).click();
  await expect(page.getByRole("heading", { name: es.login.title })).toBeVisible();
  await signIn({ page, t: es });
  await expect(page).toHaveURL("/");

  await page.goto("/einstellungen/profil");
  await page.getByLabel(es.fields.name, { exact: true }).fill("Ana");
  const answer = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: es.actions.save }).click();
  await (await answer).finished();
  await page.goto("/einstellungen");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByText(fill(es.settings.who, { name: "Ana" }))).toBeVisible();

  await page.goto("/einstellungen/profil");
  await expect(page.getByRole("radio", { name: "Español" })).toBeChecked();
  await page.getByRole("radio", { name: es.profile.followBrowser }).check();
  await page.getByRole("button", { name: es.actions.save }).click();
  await expect(page.getByText(en.success.saved)).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("radio", { name: en.profile.followBrowser })).toBeChecked();
});

test("the languages fill their rows evenly on a small phone, none stands alone", async ({ page }) => {
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/login");
    const tops = await page.locator("button[name=locale]").evaluateAll((buttons) => buttons.map((button) => Math.round(button.getBoundingClientRect().top)));
    expect(tops).toHaveLength(LOCALES.length);
    const rows = [...new Set(tops)].map((top) => tops.filter((other) => other === top).length);
    expect(Math.min(...rows), `at ${width}: ${rows}`).toBeGreaterThan(1);
  }
});
