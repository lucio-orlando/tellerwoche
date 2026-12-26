import { expect, type Locator, type Page, test } from "@playwright/test";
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

/** Somebody ends it on another device. */
async function endSession(page: Page) {
  await db`delete from session`;
  await page.context().clearCookies({ name: /access_token/ });
}

/** The server gets what the next press sends, but its answer is lost on the way. */
async function loseNextAnswer(page: Page) {
  let isLost = false;
  await page.route("**/*", async (route) => {
    if (isLost || route.request().method() !== "POST") return route.fallback();
    isLost = true;
    await route.fetch({ maxRedirects: 0 });
    await route.abort("connectionreset");
  });
}

/** Presses the button, and again after the answer was lost. */
async function pressTwice(page: Page, name: string, scope: Locator = page.locator("main")) {
  await loseNextAnswer(page);
  const button = scope.getByRole("button", { name, exact: true });
  await button.click();
  await expect(scope.getByRole("alert")).toHaveText(t.errors.noConnection);
  await button.click();
}

test("what was stored although the answer was lost is not added twice by trying again", async ({ page }) => {
  await arrive(page);
  const namesIn = async (table: "recipe" | "recipe_ingredient" | "person" | "food") => {
    const column = { recipe: "title", recipe_ingredient: "original_line", person: "name", food: "name" }[table];
    const rows = await db`select ${db(column)} as name from ${db(table)} where household_id = ${kitchen.ctx.householdId}`;
    return rows.map(({ name }) => name).sort();
  };

  for (const title of ["Fladen", "Suppe"]) {
    await page.goto("/rezepte/neu/selbst");
    await page.getByLabel(t.recipeForm.title).fill(title);
    await page.getByLabel(t.recipeForm.ingredients).fill("Salz");
    await pressTwice(page, t.recipeForm.submit);
    await expect(page).toHaveURL(/pruefen/);
  }
  expect(await namesIn("recipe")).toEqual(["Fladen", "Suppe"]);
  await page.goto("/rezepte/neu");
  await page.getByLabel(t.newRecipe.text).fill("Tee\nZutaten\n1 Prise Salz\nZubereitung\nZiehen lassen.");
  await pressTwice(page, t.newRecipe.read);
  await expect(page).toHaveURL(/pruefen/);
  expect(await namesIn("recipe")).toEqual(["Fladen", "Suppe", "Tee"]);

  await db`delete from recipe_ingredient`;
  await page.reload();
  const line = page.getByLabel(t.review.line).last();
  await line.fill("2 Eier");
  await pressTwice(page, t.review.add);
  await expect(line).toHaveValue("");
  // The same line once more is meant, and another one after a lost answer is another one.
  await line.fill("2 Eier");
  await page.getByRole("button", { name: t.review.add }).click();
  await expect(line).toHaveValue("");
  await line.fill("1 Zwiebel");
  await loseNextAnswer(page);
  await page.getByRole("button", { name: t.review.add }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.noConnection);
  await line.fill("3 Rüebli");
  await page.getByRole("button", { name: t.review.add }).click();
  await expect(line).toHaveValue("");
  expect(await namesIn("recipe_ingredient")).toEqual(["1 Zwiebel", "2 Eier", "2 Eier", "3 Rüebli"]);

  await page.goto("/einstellungen/personen");
  await page.getByLabel(t.fields.name).fill("Nora");
  await pressTwice(page, t.people.addSubmit);
  await expect(page).toHaveURL(/personen\/./);
  expect((await namesIn("person")).filter((name) => name === "Nora")).toHaveLength(1);

  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines: { "2 EL Zauberpulver": LEEK_PIE.lines["2 EL Zauberpulver"] } });
  await page.goto(`/rezepte/${id}/pruefen`);
  const food = page.getByRole("combobox", { name: t.review.food });
  await food.fill("Zauberpulver");
  await page.getByRole("option", { name: t.review.ownFood }).click();
  const dialog = page.getByRole("dialog");
  for (const [name, value] of Object.entries({ kcal: "170", protein: "10", fat: "10", carbs: "10" })) {
    await dialog.getByLabel(t.goals.fields[name as "kcal"]).fill(value);
  }
  await pressTwice(page, t.ownFood.submit, dialog);
  await expect(dialog).toHaveCount(0);
  await expect(food).toHaveValue("Zauberpulver");
  expect(await namesIn("food")).toEqual(["Zauberpulver"]);
});

test("what somebody adds after a lost answer is stored as well", async ({ page }) => {
  await arrive(page);
  await page.goto("/rezepte/neu/selbst");
  await page.getByLabel(t.recipeForm.title).fill("Fladen");
  await page.getByLabel(t.recipeForm.ingredients).fill("400 g Mehl");
  await loseNextAnswer(page);
  await page.getByRole("button", { name: t.recipeForm.submit }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.noConnection);
  await page.getByLabel(t.recipeForm.ingredients).fill("400 g Mehl\nSalz");
  await page.getByLabel(t.recipeForm.steps).fill("Kneten.");
  await page.getByRole("button", { name: t.recipeForm.submit }).click();
  await expect(page).toHaveURL(/pruefen/);
  const id = /rezepte\/([^/]+)/.exec(page.url())![1]!;
  const { ingredients, steps } = await getRecipe(kitchen.ctx, id);
  expect(ingredients.map(({ originalLine }) => originalLine)).toEqual(["400 g Mehl", "Salz"]);
  expect(steps).toEqual(["Kneten."]);
});

test("one's own change whose answer was lost is not called somebody else's", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await arrive(page);
  await page.goto(`/rezepte/${id}/bearbeiten`);
  await page.getByLabel(t.recipeForm.title).fill("Lauchkuchen");
  await pressTwice(page, t.actions.save);
  await expect(page.getByRole("heading", { name: "Lauchkuchen", level: 1 })).toBeVisible();
});

/** The server gets what the next press sends, but its answer comes only when it is let go. */
async function holdNextAnswer(page: Page) {
  const { promise: isLetGo, resolve: letGo } = Promise.withResolvers<void>();
  let isHeld = false;
  await page.route("**/*", async (route) => {
    if (isHeld || route.request().method() !== "POST") return route.fallback();
    isHeld = true;
    const response = await route.fetch({ maxRedirects: 0 });
    await isLetGo;
    // The page can be closed by now.
    await route.fulfill({ response }).catch(() => {});
  });
  return letGo;
}

const LATE = { timeout: 15_000 };

test("a form whose answer does not come says so, and can be sent again or wait on", async ({ page }) => {
  await arrive(page);
  await page.goto("/rezepte/neu/selbst");
  const title = page.getByLabel(t.recipeForm.title);
  const submit = page.getByRole("button", { name: t.recipeForm.submit });
  await title.fill("Fladen");
  await page.getByLabel(t.recipeForm.ingredients).fill("Salz");
  await holdNextAnswer(page);
  await submit.click();
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText(t.late.form)).toBeVisible(LATE);
  await expect(page.locator("[aria-live=polite]", { hasText: t.late.form })).toHaveCount(1);
  await expect(title).toHaveValue("Fladen");
  await submit.click();
  await expect(page).toHaveURL(/pruefen/);
  expect(await db`select title from recipe`).toHaveLength(1);

  // A late answer still counts as long as nobody has pressed again.
  const line = page.getByLabel(t.review.line).last();
  await line.fill("2 Eier");
  const letGo = await holdNextAnswer(page);
  await page.getByRole("button", { name: t.review.add }).click();
  await expect(page.getByText(t.late.form)).toBeVisible(LATE);
  await expect(line).toHaveValue("2 Eier");
  letGo();
  await expect(line).toHaveValue("");
  await expect(page.getByText(t.late.form)).toHaveCount(0);
  expect(await db`select id from recipe_ingredient where original_line = '2 Eier'`).toHaveLength(1);
});

test("pressing again keeps what was typed, also without a connection or a session", async ({ page }) => {
  await arrive(page);
  await page.goto("/rezepte/neu/selbst");
  const typed = { title: "Fladen", ingredients: "1 Ei\n2 dl Milch" };
  const submit = page.getByRole("button", { name: t.recipeForm.submit });
  const isKept = async (error: string) => {
    await expect(page.locator("main").getByRole("alert")).toHaveText(error);
    for (const [name, value] of Object.entries(typed)) await expect(page.getByLabel(t.recipeForm[name as keyof typeof typed])).toHaveValue(value);
  };
  for (const [name, value] of Object.entries(typed)) await page.getByLabel(t.recipeForm[name as keyof typeof typed]).fill(value);
  await holdNextAnswer(page);
  await submit.click();
  await expect(page.getByText(t.late.form)).toBeVisible(LATE);
  await page.context().setOffline(true);
  await submit.click();
  await isKept(t.errors.noConnection);
  await page.context().setOffline(false);

  await holdNextAnswer(page);
  await submit.click();
  await expect(page.getByText(t.late.form)).toBeVisible(LATE);
  await endSession(page);
  await submit.click();
  await isKept(t.errors.signedOut);
});

test("a second try that gets no answer either is waited for like the first, and a third adds nothing", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await arrive(page);
  await page.goto(`/rezepte/${id}/pruefen`);
  const line = page.getByLabel(t.review.line).last();
  const add = page.getByRole("button", { name: t.review.add });
  const late = page.getByText(t.late.form);
  await line.fill("2 Eier");
  const letFirstGo = await holdNextAnswer(page);
  await add.click();
  await expect(late).toBeVisible(LATE);
  await holdNextAnswer(page);
  await add.click();
  await expect(late).toHaveCount(0);
  await expect(add).toHaveAttribute("aria-disabled", "true");
  // Nobody waits for this one any more.
  letFirstGo();
  await expect(late).toBeVisible(LATE);
  await expect(line).toHaveValue("2 Eier");
  await add.click();
  await expect(line).toHaveValue("");
  expect(await db`select id from recipe_ingredient where original_line = '2 Eier'`).toHaveLength(1);
});

test("a link that is shown only once is not asked for twice", async ({ page }) => {
  await arrive(page);
  await page.goto("/einstellungen/personen");
  const invite = page.getByRole("button", { name: t.people.inviteSubmit });
  const letGo = await holdNextAnswer(page);
  await invite.click();
  await expect(page.getByText(t.late.once)).toBeVisible(LATE);
  await expect(invite).toHaveAttribute("aria-disabled", "true");
  letGo();
  await expect(page.getByRole("dialog").getByLabel(t.link.label)).toHaveValue(/einladung/);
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

test("a recipe survives a session that has ended meanwhile", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await arrive(page);
  const signInBeside = async () => {
    const opening = page.waitForEvent("popup");
    await page.getByRole("link", { name: t.login.newTab }).click();
    const beside = await opening;
    await signIn({ page: beside, t });
    await expect(beside).toHaveURL("/");
    await beside.close();
  };
  await page.goto("/rezepte/neu/selbst");
  await page.getByLabel(t.recipeForm.title).fill("Fladen");
  await page.getByLabel(t.recipeForm.ingredients).fill("400 g Mehl\nSalz");
  await endSession(page);
  await page.getByRole("button", { name: t.recipeForm.submit }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.signedOut);
  await expect(page.getByLabel(t.recipeForm.title)).toHaveValue("Fladen");
  await expect(page.getByLabel(t.recipeForm.ingredients)).toHaveValue("400 g Mehl\nSalz");
  await signInBeside();
  await page.getByRole("button", { name: t.recipeForm.submit }).click();
  await expect(page).toHaveURL(/pruefen/);

  await page.goto(`/rezepte/${id}/bearbeiten`);
  await page.getByLabel(t.recipeForm.title).fill("Lauchkuchen");
  await endSession(page);
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.signedOut);
  await signInBeside();
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByRole("heading", { name: "Lauchkuchen", level: 1 })).toBeVisible();

  await page.goto("/rezepte/neu");
  await page.getByLabel(t.newRecipe.text).fill("Zopf mit viel Butter");
  // After a month without use, the browser has dropped the cookies itself.
  await page.context().clearCookies();
  await page.getByRole("button", { name: t.newRecipe.read }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.signedOut);
  await expect(page.getByLabel(t.newRecipe.text)).toHaveValue("Zopf mit viel Butter");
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
