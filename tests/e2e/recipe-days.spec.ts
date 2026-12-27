import { expect, type Page, test } from "@playwright/test";
import { addDays, dateOf, todayInZurich, weekdayOf } from "@/domain/dates";
import { formatDate, formatShortDay } from "@/i18n/format";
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
test.beforeEach(async ({ page }) => {
  const { ctx, anna } = await createKitchen();
  recipes = await cookbook(ctx);
  const cook = (recipeId: string, date: string) =>
    saveMeal(ctx, { type: "recipe", date, slot: "abendessen", recipeId, eaters: [anna], guests: 0, servingsToCook: 2 });
  await cook(recipes.magronen, today);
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
