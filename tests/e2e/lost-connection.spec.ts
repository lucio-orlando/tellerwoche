import { expect, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { getRecipe } from "@/server/recipes";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
});

async function arrive(page: Page) {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
}

/** Presses the button without a connection, and leaves it working again. */
async function pressOffline(page: Page, name: string) {
  await page.context().setOffline(true);
  await page.getByRole("button", { name, exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.noConnection);
  await page.context().setOffline(false);
}

test("a recipe written by hand survives a lost connection", async ({ page }) => {
  await arrive(page);
  await page.goto("/rezepte/neu/selbst");
  const typed = { title: "Fladen", servings: "4", ingredients: "400 g Mehl\nSalz", steps: "Kneten.\nBacken." };
  for (const [name, value] of Object.entries(typed)) await page.getByLabel(t.recipeForm[name as keyof typeof typed]).fill(value);
  await pressOffline(page, t.recipeForm.submit);
  for (const [name, value] of Object.entries(typed)) {
    await expect(page.getByLabel(t.recipeForm[name as keyof typeof typed])).toHaveValue(value);
  }
  await page.getByRole("button", { name: t.recipeForm.submit }).click();
  await expect(page).toHaveURL(/pruefen/);
  expect(await db`select title from recipe`).toMatchObject([{ title: "Fladen" }]);
});

test("so do a link, a pasted text and one that is far too long to be sent", async ({ page }) => {
  await arrive(page);
  await page.goto("/rezepte/neu");
  await page.getByLabel(t.newRecipe.link).fill("kueche.example/zopf");
  await pressOffline(page, t.newRecipe.import);
  await expect(page.getByLabel(t.newRecipe.link)).toHaveValue("kueche.example/zopf");
  const text = page.getByLabel(t.newRecipe.text);
  const book = "Ein ganzes Kochbuch. ".repeat(60_000);
  await text.fill(book);
  await page.getByRole("button", { name: t.newRecipe.read }).click();
  await expect(text).toHaveAccessibleDescription(t.errors.textTooLong);
  expect((await text.inputValue()).length).toBe(book.length);
});

test("so does an answer to a line", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines: { "1 Packung Petersilie": LEEK_PIE.lines["1 Packung Petersilie"] } });
  await arrive(page);
  await page.goto(`/rezepte/${id}/pruefen`);
  const weight = page.getByLabel("Was wiegt 1 Packung in g?");
  await weight.fill("30");
  await pressOffline(page, t.review.save);
  await expect(weight).toHaveValue("30");
  await expect(page.getByRole("combobox", { name: t.review.food })).toHaveValue("Petersilie");
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
  expect((await getRecipe(kitchen.ctx, id)).ingredients[0]!.grams).toBeCloseTo(30);
});

test("so do the settings, and the login keeps everything but the password", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel(t.fields.email).fill("anna@example.ch");
  await page.getByLabel(t.fields.password, { exact: true }).fill("ein langes Passwort");
  await pressOffline(page, t.login.submit);
  await expect(page.getByLabel(t.fields.email)).toHaveValue("anna@example.ch");
  await expect(page.getByLabel(t.fields.password, { exact: true })).toHaveValue("");
  await arrive(page);
  await page.goto("/einstellungen/ziele");
  await page.getByLabel(t.goals.fields.kcal).fill("2100");
  await pressOffline(page, t.actions.save);
  await expect(page.getByLabel(t.goals.fields.kcal)).toHaveValue("2100");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.saved })).toBeVisible();
});

test("without JavaScript, the pages before the login say that the app needs it", async ({ browser, page }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false, locale: "de-CH" });
  const without = await plain.newPage();
  for (const path of ["/login", "/setup", "/einladung/x", "/passwort/x"]) {
    await without.goto(path);
    // `getByText` leaves out what stands in a `noscript`.
    const notice = without.locator("noscript p");
    await expect(notice, path).toBeVisible();
    await expect(notice).toHaveText(t.login.needsJavaScript);
  }
  await plain.close();
  await page.goto("/login");
  await expect(page.getByLabel(t.fields.email)).toBeVisible();
  await expect(page.locator("noscript")).toBeHidden();
});
