import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { addDays, todayInZurich } from "@/domain/dates";
import { amountText } from "@/i18n/amount";
import { fill, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { saveRecipe } from "@/server/recipes";
import { picture } from "../pictures";
import { db } from "./db";
import { everywhere, type Visit } from "./everywhere";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";

test.describe.configure({ timeout: 600_000 });

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
});

const today = todayInZurich();
const cook = (recipeId: string, date: string) =>
  saveMeal(kitchen.ctx, { type: "recipe", date, slot: "abendessen", recipeId, eaters: [kitchen.anna], guests: 0, servingsToCook: 2 });

const localeOf = async ({ page }: Visit) => (await page.locator("html").getAttribute("lang")) as Locale;

test("the list and the ways to a new recipe look right", async ({ browser }) => {
  await everywhere(browser, async ({ page, t, check }) => {
    await db`truncate recipe cascade`;
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/rezepte");
    await expect(page.getByRole("heading", { name: t.recipes.emptyTitle })).toBeVisible();
    await check("recipes-empty");

    await page.getByRole("link", { name: t.recipes.add }).click();
    await expect(page.getByLabel(t.newRecipe.link)).toBeVisible();
    await check("new-recipe");
    await page.getByLabel(t.newRecipe.link).fill("lauchwaehe");
    await page.getByRole("button", { name: t.newRecipe.import }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.pageUnsafe);
    await expect(page.getByLabel(t.newRecipe.link)).toHaveValue("lauchwaehe");
    await check("new-recipe-error");
    await page.getByRole("link", { name: t.newRecipe.write }).click();
    await expect(page.getByLabel(t.recipeForm.title)).toBeVisible();
    await check("write-recipe");

    const id = await importRecipe(kitchen.ctx, LEEK_PIE);
    await importRecipe(kitchen.ctx, { ...LEEK_PIE, title: "Omas Zwiebelkuchen mit Speck und Kümmel vom Blech", servings: null });
    await addPicture(id);
    await page.goto("/rezepte");
    await expect(page.getByRole("link", { name: LEEK_PIE.title })).toBeVisible();
    await check("recipes");
    await page.goto("/rezepte?suche=kuchenblech");
    await expect(page.getByRole("heading", { name: t.recipes.nothingTitle })).toBeVisible();
    await check("recipes-nothing");
    await page.goto(`/rezepte/${id}`);
    await expect(page.getByRole("heading", { name: LEEK_PIE.title, level: 1 })).toBeVisible();
    await check("recipe");
    await page.goto(`/rezepte/${id}/bearbeiten`);
    await expect(page.getByRole("heading", { name: t.recipeForm.edit, level: 1 })).toBeVisible();
    await check("edit-recipe");
  });
});

test("recipes with the colour of the day for which they are planned look right", async ({ browser }) => {
  await fillPantry(kitchen.ctx, { Lauch: { is: 5000 } });
  const isToday = await importRecipe(kitchen.ctx, LEEK_PIE);
  const isLater = await importRecipe(kitchen.ctx, { ...LEEK_PIE, title: "Lauchkuchen" });
  await importRecipe(kitchen.ctx, { ...LEEK_PIE, title: "Lauchsuppe" });
  await addPicture(isToday);
  await cook(isToday, today);
  // So far ahead that the tag has the date as well.
  await cook(isLater, addDays(today, 9));
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signedIn(visit);
    const areas = page.locator("main [data-day]");
    for (const [path, name] of [["/rezepte", "recipes-planned"], ["/rezepte?da=1", "recipes-planned-at-home"]] as const) {
      await page.goto(path);
      await expect(page.getByRole("link", { name: "Lauchsuppe" })).toBeVisible();
      await expect(areas).toHaveCount(2);
      await check(name);
    }
    await page.goto(`/rezepte/${isToday}`);
    await expect(areas).toContainText(t.recipe.plannedToday.abendessen);
    await check("recipe-today");
    await page.goto(`/rezepte/${isLater}`);
    await expect(areas).toContainText("Lauchkuchen");
    await check("recipe-later");
  });
});

/**
 * The words of the buttons in the page with the colour of the letters around them as their surface, which on the area of a
 * day are those of that day. Round ones and answers that are chosen are something else.
 */
const mainButtons = (page: Page) =>
  page.locator("main :is(a, button):not([aria-current], [aria-pressed])").evaluateAll((all) =>
    all
      .filter((one) => one.checkVisibility() && one.getBoundingClientRect().height >= 50)
      .filter((one) => getComputedStyle(one).backgroundColor === getComputedStyle(one.closest("[data-day]") ?? document.body).color)
      .map((one) => one.textContent),
  );

test("no screen has more than one main button", async ({ page }) => {
  test.setTimeout(60_000);
  const t = messages.en;
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  const isMain = async (path: string, button: string) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await mainButtons(page), path).toEqual([button]);
  };
  await isMain("/rezepte", t.recipes.add);
  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, servings: null });
  const settled = await importRecipe(kitchen.ctx, { ...LEEK_PIE, servings: null, lines: { Salz: LEEK_PIE.lines.Salz } });
  await isMain("/rezepte/neu", t.newRecipe.import);
  await isMain("/rezepte/neu/selbst", t.recipeForm.submit);
  await isMain(`/rezepte/${id}/bearbeiten`, t.actions.save);
  // Without servings, nothing can be planned yet, and the check asks for them first.
  await isMain(`/rezepte/${id}`, t.cooking.title);
  await isMain(`/rezepte/${id}/pruefen`, t.actions.save);
  await isMain(`/rezepte/${settled}/pruefen`, t.actions.save);
  await db`update recipe set servings = 4`;
  await isMain(`/rezepte/${id}`, t.recipe.plan);
  await isMain(`/rezepte/${id}/pruefen`, t.review.accept);
  await isMain(`/rezepte/${settled}/pruefen`, t.recipe.plan);
  const phone = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await isMain("/rezepte", t.recipes.addShort);
  await isMain("/rezepte?da=1", t.recipes.toStock);
  await isMain(`/rezepte/${id}`, t.recipe.plan);
  await cook(id, today);
  await cook(settled, addDays(today, 2));
  for (const size of [phone, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await isMain(`/rezepte/${id}`, t.cooking.title);
    await isMain(`/rezepte/${settled}`, t.recipe.plan);
  }
});

test("on a phone, the line that somebody writes in never lies behind the button that saves a recipe", async ({ page }) => {
  const t = messages.en;
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.setViewportSize({ width: 360, height: 560 });
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  /** The room above and below the text of a field. */
  const [PADDING, LINE] = [12, 24];
  for (const [path, submit] of [[`/rezepte/${id}/bearbeiten`, t.actions.save], ["/rezepte/neu/selbst", t.recipeForm.submit]] as const) {
    await page.goto(path);
    const save = page.getByRole("button", { name: submit, exact: true });
    await expect(save).toBeInViewport({ ratio: 1 });
    const fields = page.locator("form :is(input:not([type=hidden]), textarea)");
    await fields.first().focus();
    for (let index = 0; index < (await fields.count()); index++) {
      const field = fields.nth(index);
      if (index > 0) await page.keyboard.press("Tab");
      await expect(field).toBeFocused();
      const what = `${path}: field ${index + 1}`;
      const button = (await save.boundingBox())!;
      expect((await field.boundingBox())!.y + PADDING + LINE, what).toBeLessThanOrEqual(button.y);
      const isLong = await field.evaluate((element) => {
        if (element instanceof HTMLTextAreaElement) element.setSelectionRange(element.value.length, element.value.length);
        return element instanceof HTMLTextAreaElement;
      });
      if (!isLong) continue;
      await page.keyboard.type("One line\n".repeat(9));
      const { y, height } = (await field.boundingBox())!;
      expect(y + height - PADDING, `${what}, last line`).toBeLessThanOrEqual(button.y);
    }
    await page.keyboard.press("Tab");
    await expect(save).toBeFocused();
  }
  // The navigation and a ring, and the button. On a low screen that scrolls along, so there is no room to keep for it.
  const roomBelow = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom);
  await page.locator("textarea").first().focus();
  expect(await roomBelow()).toBe("160px");
  await page.setViewportSize({ width: 740, height: 360 });
  expect(await roomBelow()).toBe("72px");
});

async function addPicture(recipeId: string) {
  const image = randomUUID();
  await db`insert into image (id, household_id) values (${image}, ${kitchen.ctx.householdId})`;
  await db`update recipe set image_id = ${image} where id = ${recipeId}`;
  const folder = join(process.env.DATA_DIR!, "images");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, `${image}.webp`), await picture(800, 600).webp().toBuffer());
}

test("the review looks right from the first question to the end", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    const locale = await signedIn(visit);
    await db`truncate recipe, food_name cascade`;
    await db`delete from food_portion where household_id is not null`;
    const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, servings: null });
    await db`update recipe set servings_text = '1 Blech (ca. 4 Stück)' where id = ${id}`;
    await page.goto(`/rezepte/${id}/pruefen`);
    await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toBeVisible();
    await check("review-servings");
    await page.getByLabel(t.recipeForm.servings).fill("4");
    await page.getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toHaveCount(0);
    await expect(page.getByText(plural(t.review.open, 3, locale))).toBeVisible();
    await check("review-suggestion");
    await page.getByRole("button", { name: t.review.accept }).click();
    await expect(page.getByRole("heading", { name: "1 Packung Petersilie", level: 2 })).toBeFocused();
    await check("review-weight");
    await page.getByRole("button", { name: t.review.ignore, exact: true }).click();
    await expect(page.getByRole("heading", { name: "2 EL Zauberpulver", level: 2 })).toBeFocused();
    await page.getByRole("combobox", { name: t.review.food }).fill("mehl");
    await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
    // All of it, but for less than one of its 49 pixels, which the browser can round away.
    await expect(page.getByRole("option", { name: t.review.ownFood })).toBeInViewport({ ratio: 48 / 49 });
    await check("review-search");
    await page.getByRole("combobox", { name: t.review.food }).fill("xyzxyz");
    await expect(page.getByText(t.review.noFood).first()).toBeVisible();
    await check("review-search-nothing");
    await page.getByRole("option", { name: t.review.ownFood }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(t.ownFood.name).fill("Zauberpulver");
    for (const name of ["kcal", "protein", "fat", "carbs"] as const) await dialog.getByLabel(t.goals.fields[name], { exact: true }).fill("0");
    await dialog.getByRole("button", { name: t.ownFood.submit }).click();
    await expect(dialog.getByText(t.errors.zeroNutrients)).toBeVisible();
    await check("review-own-food");
    await dialog.getByRole("button", { name: t.actions.close }).click();
    await page.getByRole("button", { name: t.review.noAmount, exact: true }).click();
    await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
    await check("review-done");
  });
});

test("what the app is not sure about looks right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    const locale = await signedIn(visit);
    await db`truncate recipe, food_name cascade`;
    await db`delete from food_portion where household_id is not null`;
    const butter = { ...LEEK_PIE.lines["2 dl Rahm"], quantity: { min: 100, max: 100 }, unit: "g", foodName: "Butter", note: "und 200 g Zucker" } as const;
    const lines = { "100 g Butter und 200 g Zucker": butter, "1 Packung Petersilie": LEEK_PIE.lines["1 Packung Petersilie"] };
    const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, servings: null, lines });
    await db`update recipe set servings_text = '6' where id = ${id}`;
    await page.goto(`/rezepte/${id}`);
    await expect(page.getByRole("heading", { name: LEEK_PIE.title, level: 1 })).toBeVisible();
    await check("recipe-note");
    await page.goto(`/rezepte/${id}/pruefen`);
    await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toBeVisible();
    await expect(page.getByLabel(t.recipeForm.servings)).toHaveValue("6");
    await check("review-servings-guess");
    await page.getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toHaveCount(0);
    await check("review-note");
    await page.getByRole("button", { name: t.review.accept }).click();
    await expect(page.getByRole("heading", { name: "1 Packung Petersilie", level: 2 })).toBeFocused();
    const packet = amountText({ min: 1, max: 1 }, "packung", { locale, t });
    const weight = page.getByRole("textbox", { name: fill(t.review.weightOf.one, { amount: packet }) });
    await weight.fill("6000");
    await page.getByRole("button", { name: t.review.save }).click();
    await expect(weight).toBeFocused();
    await expect(weight).toHaveAttribute("aria-invalid", "true");
    await check("review-unusual-weight");

    const empty = await saveRecipe(kitchen.ctx, { title: "Idee", servings: 2, steps: [] });
    await page.goto(`/rezepte/${empty}`);
    await expect(page.getByText(t.nutrition.needsIngredients)).toBeVisible();
    await check("recipe-empty");
    await page.goto("/rezepte/neu/selbst");
    await page.getByLabel(t.recipeForm.title).fill("Fladen");
    await page.getByLabel(t.recipeForm.ingredients).fill("400 g Mehl");
    await page.context().setOffline(true);
    await page.getByRole("button", { name: t.recipeForm.submit }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.noConnection);
    await page.context().setOffline(false);
    await check("write-recipe-offline");
  });
});

async function signedIn(visit: Visit) {
  await signIn(visit);
  await expect(visit.page).toHaveURL("/");
  return localeOf(visit);
}

test("60 lines on a phone: every answer brings the next line to the same place", async ({ browser }) => {
  const lines = Object.fromEntries(
    Array.from({ length: 60 }, (_, index) => [`${index + 1} g Hackfleisch, Beutel ${index}`, { ...LEEK_PIE.lines["300 g Hackfleisch"] }]),
  );
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines });
    await signedIn(visit);
    await page.goto(`/rezepte/${id}/pruefen`);
    const accept = page.getByRole("button", { name: t.review.accept });
    await accept.scrollIntoViewIfNeeded();
    const top = async () => Math.round((await accept.boundingBox())!.y);
    let before: number | undefined;
    for (let count = 0; count < 3; count++) {
      const line = await page.locator("main h2").first().textContent();
      await accept.click();
      await expect(page.locator("main h2").first()).not.toHaveText(line!);
      await expect(page.locator("main h2").first()).toBeFocused();
      if (before !== undefined) expect(Math.abs((await top()) - before)).toBeLessThan(4);
      before = await top();
    }
    await check("review-60-lines");
  });
});
