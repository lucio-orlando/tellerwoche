import { expect, type Locator, type Page, test } from "@playwright/test";
import { CATEGORIES, type Category, isKnown, isStrength } from "@/domain/strengths";
import { addressOf } from "@/app/(app)/rezepte/address";
import { amountText } from "@/app/(app)/rezepte/ranking-texts";
import { fill, plural } from "@/i18n/format";
import { messages } from "@/messages";
import { createFood } from "@/server/foods";
import { rankRecipes } from "@/server/ranking";
import { createRecipe, getRecipe } from "@/server/recipes";
import { db } from "./db";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const i18n = { locale: "de-CH", t } as const;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  recipes = await cookbook(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const main = (page: Page) => page.getByRole("main");
const tabs = (page: Page) => page.getByRole("navigation", { name: t.categories.label });
const tab = (page: Page, category: Category | null) => tabs(page).getByRole("link", { name: category ? t.categories.by[category] : t.categories.all, exact: true });
/** The ranked recipes, without those that have no place. */
const rows = (page: Page) => main(page).locator("ol").getByRole("listitem");
const withoutPlace = (page: Page) => main(page).getByRole("region", { name: t.ranking.leftOut }).getByRole("listitem");
const open = (page: Page, category: Category, more: { search?: string; isAtHome?: boolean } = {}) =>
  page.goto(addressOf({ search: "", isAtHome: false, ...more, category }));

test("each category has its own order, with the place and the value of every recipe", async ({ page }) => {
  await page.goto("/rezepte");
  await expect(tab(page, null)).toHaveAttribute("aria-current", "true");
  for (const category of CATEGORIES) {
    await tab(page, category).click();
    await expect(page).toHaveURL(addressOf({ search: "", isAtHome: false, category }));
    await expect(tab(page, category)).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveTitle(`${t.recipes.title}: ${t.categories.by[category]} – Tellerwoche`);
    const { places } = await rankRecipes(kitchen.ctx, category);
    expect(places).toHaveLength(8);
    await expect(rows(page)).toHaveCount(8);
    for (const [i, { item, value, place }] of places.entries()) {
      const row = rows(page).nth(i);
      await expect(row).toContainText(item.title);
      await expect(row).toContainText(fill(t.ranking.place, { place }));
      await expect(row).toContainText(amountText(category, value, i18n));
    }
    await expect(main(page).getByText(t.ranking.meaning[category])).toBeVisible();
  }
  await tab(page, null).click();
  await expect(page).toHaveURL("/rezepte");
  await expect(main(page).locator("ol")).toHaveCount(0);
});

test("a recipe without a value is named with the reason, and leads to itself", async ({ page }) => {
  await open(page, "protein");
  await expect(withoutPlace(page)).toHaveText(["Omas Käseschnitten Portionen fehlen", "Lauchwähe mit Greyerzer Von 1 Zutat fehlt die Angabe"]);
  await withoutPlace(page).last().getByRole("link").click();
  await expect(page).toHaveURL(`/rezepte/${recipes.waehe}`);
});

test("a search and what is at home leave the places as they are among all recipes", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  const { places } = await rankRecipes(kitchen.ctx, "protein");
  const placeOf = (id: string) => fill(t.ranking.place, { place: places.find(({ item }) => item.id === id)!.place });
  await open(page, "protein");
  await page.getByRole("searchbox").fill("suppe");
  await expect(page).toHaveURL("/rezepte?nach=protein&suche=suppe");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(placeOf(recipes.suppe));
  // Those that nobody looks for are not missing either.
  await expect(withoutPlace(page)).toHaveCount(0);
  await page.getByRole("link", { name: t.recipes.atHome }).click();
  await expect(page).toHaveURL("/rezepte?nach=protein&da=1&suche=suppe");
  await expect(rows(page)).toContainText("Es fehlt: Kürbis");
  await tab(page, "fibre").click();
  await expect(page).toHaveURL("/rezepte?nach=ballaststoffe&da=1&suche=suppe");
  await expect(rows(page)).toHaveCount(1);
  await page.goBack();
  await expect(tab(page, "protein")).toHaveAttribute("aria-current", "true");
  await page.goBack();
  await expect(page.getByRole("link", { name: t.recipes.atHome })).not.toHaveAttribute("aria-current");
  await expect(page.getByRole("searchbox")).toHaveValue("suppe");
  await page.getByRole("searchbox").fill("raclette");
  await expect(main(page).getByText(fill(t.recipes.nothingText, { search: "raclette" }))).toBeVisible();
});

test("neither the text nor the category gets lost on a slow connection", async ({ page }) => {
  await page.goto("/rezepte");
  await page.route(/\/rezepte\?.*_rsc/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue().catch(() => {});
  });
  await page.getByRole("searchbox").fill("suppe");
  await tab(page, "protein").click();
  await expect(page).toHaveURL("/rezepte?nach=protein&suche=suppe");
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL("/rezepte?nach=protein&suche=suppe");
  await expect(rows(page)).toHaveCount(1);
});

test("if none of the recipes has a place, the page says so and why, and tells whether others have one", async ({ page }) => {
  await open(page, "protein", { search: "käseschnitten" });
  await expect(main(page).getByRole("heading", { name: t.ranking.noneOfThese })).toBeVisible();
  await expect(withoutPlace(page)).toHaveCount(1);
  await db`update recipe set archived_at = now() where id <> ${recipes.schnitten}`;
  await open(page, "protein");
  await expect(main(page).getByRole("heading", { name: t.ranking.nothingTitle })).toBeVisible();
  await expect(withoutPlace(page)).toHaveCount(1);
});

test("on a phone, the chosen category is in sight", async ({ page }) => {
  await open(page, "kcal");
  await expect(rows(page)).toHaveCount(8);
  await expect(tab(page, "kcal")).toBeInViewport({ ratio: 1 });
  await expect(tab(page, null)).not.toBeInViewport();
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("the bars are as long as the values, and the mark is at the limit", async ({ page }) => {
    for (const category of ["protein", "saturatedFat"] as const) {
      await open(page, category);
      const { places } = await rankRecipes(kitchen.ctx, category);
      await expect(rows(page)).toHaveCount(8);
      const widths = await rows(page).locator("[data-bar]").evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width));
      const highest = places.findIndex(({ value }) => value === Math.max(...places.map((place) => place.value)));
      for (const [i, { value }] of places.entries()) expect(widths[i]! / widths[highest]!).toBeCloseTo(value / places[highest]!.value, 1);
      const endOf = async (of: Locator) => (await of.boundingBox())!;
      const mark = await endOf(main(page).locator("[data-mark]").first());
      const [bar, limit] = [await endOf(rows(page).nth(highest).locator("[data-bar]")), { protein: 20, saturatedFat: 10 }[category]];
      expect(mark.x + mark.width - bar.x).toBeCloseTo((bar.width * limit) / places[highest]!.value, -0.5);
      const isDark = (row: number) => rows(page).nth(row).locator("[data-bar]").evaluate((one) => getComputedStyle(one).backgroundColor === getComputedStyle(document.body).color);
      for (const [i, { item }] of places.entries()) expect(await isDark(i), item.title).toBe(isStrength(category, item.measures[category]));
    }
  });

  test("all categories are in sight, below the search", async ({ page }) => {
    await open(page, "protein");
    for (const category of [null, ...CATEGORIES]) await expect(tab(page, category)).toBeInViewport({ ratio: 1 });
  });
});

test.describe("the page of a recipe", () => {
  const inside = (page: Page) => main(page).getByRole("region", { name: t.ranking.inside });

  test("says what is much in it, and its place", async ({ page }) => {
    await page.goto(`/rezepte/${recipes.dal}`);
    const { measures } = await getRecipe(kitchen.ctx, recipes.dal);
    const facts = inside(page).getByRole("listitem");
    await expect(facts).toHaveCount(4);
    for (const category of ["protein", "fibre", "produce", "saturatedFat"] as const) {
      const measure = measures[category];
      if (!isKnown(measure)) throw new Error("Not known");
      const name = isStrength(category, measure) ? t.ranking.strengths[category] : t.ranking.names[category];
      const fact = facts.filter({ has: page.getByText(name, { exact: true }) });
      const { places } = await rankRecipes(kitchen.ctx, category);
      const { place } = places.find(({ item }) => item.id === recipes.dal)!;
      await expect(fact).toContainText(amountText(category, measure.value, i18n));
      await expect(fact).toContainText(fill(t.ranking.placeOf, { place, count: 8 }));
    }
    await facts.first().getByRole("link").click();
    await expect(page).toHaveURL("/rezepte?nach=protein");
    await expect(tab(page, "protein")).toHaveAttribute("aria-current", "true");
  });

  test("has the calories above the ingredients on a phone, and beside the dish on a computer", async ({ page }) => {
    const topOf = async (found: Locator) => (await found.boundingBox())!.y;
    const kcal = main(page).getByRole("definition").first();
    const ingredients = main(page).getByRole("heading", { name: t.recipe.ingredients });
    const facts = main(page).getByRole("listitem").filter({ hasText: t.ranking.names.protein });
    const title = main(page).getByRole("heading", { name: t.ranking.inside });
    await page.goto(`/rezepte/${recipes.dal}`);
    expect(await topOf(kcal)).toBeLessThan(await topOf(ingredients));
    expect(await topOf(ingredients)).toBeLessThan(await topOf(title));
    expect(await topOf(title)).toBeLessThan(await topOf(facts));
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(title).toHaveCount(1);
    expect(await topOf(ingredients)).toBeLessThan(await topOf(title));
    expect(await topOf(title)).toBeLessThan(await topOf(kcal));
    expect(await topOf(kcal)).toBeLessThan(await topOf(facts));
  });

  test("says of a single value that it is missing", async ({ page }) => {
    // On its label, many a food says nothing about fibre.
    const extras = { fibre: null, saturatedFat: 1 };
    const foodId = await createFood(kitchen.ctx, { name: "Hausbrot", section: "brot", per100g: { kcal: 250, protein: 9, fat: 2, carbs: 48 }, extras });
    const recipe = { title: "Brot", servings: 2, servingsText: null, steps: [], sourceUrl: null, imageId: null };
    const line = { originalLine: "300 g Hausbrot", quantity: { min: 300, max: 300 }, unit: "g", foodWord: "Hausbrot", foodId, note: null, status: "ok", uncertain: false } as const;
    await page.goto(`/rezepte/${await createRecipe(kitchen.ctx, recipe, [line])}`);
    await expect(inside(page).getByRole("listitem")).toHaveCount(4);
    await expect(inside(page).getByText("Von 1 Zutat fehlt die Angabe")).toHaveCount(1);
  });

  test("does not say four times that an ingredient is unknown, nor anything without servings", async ({ page }) => {
    await page.goto(`/rezepte/${recipes.waehe}`);
    await expect(main(page).getByText(plural(t.nutrition.missing, 1, "de-CH"))).toBeVisible();
    await expect(inside(page)).toHaveCount(0);
    await page.goto(`/rezepte/${recipes.schnitten}`);
    await expect(main(page).getByText(t.nutrition.needsServings)).toBeVisible();
    await expect(inside(page)).toHaveCount(0);
  });
});
