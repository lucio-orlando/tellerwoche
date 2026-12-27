import { expect, type Page, test } from "@playwright/test";
import { addDays, dateOf, todayInZurich, weekdayOf } from "@/domain/dates";
import { fill, formatDate, formatShortDay, plural } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const today = todayInZurich();
const later = addDays(today, 3);
const nextWeek = addDays(today, 8);
const dayOf = (date: string) => String(weekdayOf(dateOf(date)));

let recipes: Record<RecipeName, string>;
let mealToday: string;
test.beforeEach(async ({ page }) => {
  const { ctx, anna } = await createKitchen();
  recipes = await cookbook(ctx);
  const cook = (recipeId: string, date: string) =>
    saveMeal(ctx, { type: "recipe", date, slot: "abendessen", recipeId, eaters: [anna], guests: 0, servingsToCook: 2 });
  mealToday = await cook(recipes.magronen, today);
  await cook(recipes.magronen, later);
  await cook(recipes.waehe, later);
  await cook(recipes.dal, nextWeek);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const dish = (page: Page, name: RegExp) => page.locator("main").getByRole("listitem").filter({ has: page.getByRole("link", { name }) });

test("the list says for each recipe when it is cooked next", async ({ page }) => {
  await page.goto("/rezepte");
  const tag = (name: RegExp) => dish(page, name).locator("[data-day]");
  await expect(tag(/Älplermagronen/)).toHaveAttribute("data-day", dayOf(today));
  await expect(tag(/Älplermagronen/)).toHaveAttribute("data-today", "true");
  await expect(tag(/Lauchwähe/)).toHaveAttribute("data-day", dayOf(later));
  await expect(tag(/Lauchwähe/)).toContainText(formatShortDay(dateOf(later), "de-CH"));
  // The same day of the week comes sooner as well, so its name alone would mislead.
  await expect(tag(/Dal/)).toContainText(formatDate(dateOf(nextWeek), "de-CH", { weekday: "long", day: "numeric", month: "long" }));
  await expect(page.locator("main [data-day]")).toHaveCount(3);
  const spoken = new RegExp(`Lauchwähe.*${t.plan.planned}: ${formatDate(dateOf(later), "de-CH", { weekday: "long" })}`);
  await expect(page.getByRole("link", { name: spoken })).toBeVisible();
});

test("the page of a recipe has the colour of its next day, and offers first what is next", async ({ page }) => {
  const head = page.locator("main header");
  const area = head.locator("[data-day]");
  const ways = head.getByRole("link").filter({ hasText: new RegExp(`${t.cooking.title}|${t.recipe.plan}`) });
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`/rezepte/${recipes.magronen}`);
    await expect(area).toHaveAttribute("data-day", dayOf(today));
    await expect(area).toHaveAttribute("data-today", "true");
    await expect(area).toContainText(t.recipe.plannedToday.abendessen);
    await expect(ways).toHaveText([t.cooking.title, t.recipe.plan]);
    await expect(ways.first()).toHaveAttribute("href", `/plan/${mealToday}/kochen`);

    await page.goto(`/rezepte/${recipes.waehe}`);
    await expect(area).toHaveAttribute("data-day", dayOf(later));
    await expect(area).not.toHaveAttribute("data-today");
    await expect(area).toContainText(fill(t.recipe.plannedFor, { when: formatDate(dateOf(later), "de-CH", { weekday: "long" }) }));
    await expect(ways).toHaveText([t.recipe.plan, t.cooking.title]);
    await expect(ways.last()).toHaveAttribute("href", `/rezepte/${recipes.waehe}/kochen`);

    await page.goto(`/rezepte/${recipes.dal}`);
    await expect(area).toContainText(formatDate(dateOf(nextWeek), "de-CH", { day: "numeric", month: "long" }));

    await page.goto(`/rezepte/${recipes.curry}`);
    await expect(head).toContainText(plural(t.recipes.servings, 4, "de-CH"));
    await expect(area).toHaveCount(0);
    await expect(ways).toHaveText([t.recipe.plan, t.cooking.title]);

    // Nobody knows how much of it to cook, so it cannot be planned.
    await page.goto(`/rezepte/${recipes.schnitten}`);
    await expect(ways).toHaveText([t.cooking.title]);
  }
});
