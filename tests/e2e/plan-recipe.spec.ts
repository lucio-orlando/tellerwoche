import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill, formatDate } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";
import { lookThrough } from "./views";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const today = todayInZurich();
const monday = addDays(mondayOf(today), 7);
/** The first evening without a dinner, whenever the tests run. */
const tuesday = addDays(monday, 1);
const weekUrl = `/?woche=${monday}`;

let recipes: Record<RecipeName, string>;
let recipeUrl: string;
test.beforeEach(async ({ page }) => {
  const { ctx, anna } = await createKitchen();
  recipes = await cookbook(ctx);
  recipeUrl = `/rezepte/${recipes.magronen}`;
  for (let date = today; date < tuesday; date = addDays(date, 1)) {
    await saveMeal(ctx, { type: "note", date, slot: "abendessen", text: "Auswärts", eaters: [anna] });
  }
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const sheet = (page: Page) => page.getByRole("dialog");
const link = (page: Page) => page.getByRole("link", { name: t.recipe.plan, exact: true });
const dish = (page: Page) => page.getByRole("region", { name: "Dienstag" }).getByRole("button", { name: /Älplermagronen/ });

/** From the page of the recipe to the open sheet. */
async function start(page: Page) {
  await page.goto(recipeUrl);
  await link(page).click();
  await expect(sheet(page)).toHaveAccessibleName(/Älplermagronen/);
  // Nobody asks for it a second time by loading the page again.
  await expect(page).toHaveURL(weekUrl);
}

test("a recipe is planned from its own page, on the next evening without a dinner", async ({ page }) => {
  await start(page);
  const written = formatDate(new Date(`${tuesday}T12:00:00Z`), "de-CH", { weekday: "long", day: "numeric", month: "long" });
  await expect(sheet(page).getByRole("radio", { name: written })).toBeChecked();
  await expect(sheet(page).getByRole("radio", { name: t.slots.abendessen })).toBeChecked();
  await sheet(page).getByRole("button", { name: t.plan.submit }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(dish(page)).toBeInViewport();
  await expect(page.getByRole("button", { name: fill(t.week.add, { day: "Dienstag" }) })).toBeFocused();
  expect(await db`select date::text as date, slot from planned_meal where recipe_id = ${recipes.magronen}`).toEqual([{ date: tuesday, slot: "abendessen" }]);

  await page.reload();
  await openDay(page, tuesday);
  await expect(dish(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(weekUrl);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 480 }, hasTouch: true, isMobile: true });

  test("the week shows the day for which it was planned", async ({ page }) => {
    await start(page);
    await sheet(page).getByRole("button", { name: t.plan.submit }).click();
    await expect(sheet(page)).toHaveCount(0);
    // The browser brings the place back that the week had below the sheet.
    await page.waitForTimeout(500);
    await expect(dish(page)).toBeInViewport({ ratio: 1 });
  });
});

test("going back leads from the sheet to the week and then to the recipe", async ({ page }) => {
  await start(page);
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(weekUrl);
  await page.goBack();
  await expect(page).toHaveURL(recipeUrl);
  await expect(link(page)).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(weekUrl);
  await expect(page.getByRole("region", { name: "Dienstag" })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(sheet(page)).toHaveCount(0);

  // The same once more, as somebody who has only had a look.
  await page.goBack();
  await link(page).click();
  await expect(sheet(page)).toHaveAccessibleName(/Älplermagronen/);
  await sheet(page).getByRole("button", { name: t.actions.close }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(weekUrl);
  await expect(page.getByRole("button", { name: fill(t.week.add, { day: "Dienstag" }) })).toBeFocused();
});

test("a recipe that nobody can plan is not offered, and says why", async ({ page }) => {
  const asked = `/?planen=${recipes.magronen}`;
  await db`update recipe set servings = null where id = ${recipes.magronen}`;
  await page.goto(asked);
  await expect(page).toHaveURL(recipeUrl);
  await expect(page.getByText(t.recipes.noServings)).toBeVisible();
  await expect(link(page)).toHaveCount(0);
  await db`update recipe set servings = 4, archived_at = now() where id = ${recipes.magronen}`;
  await page.goto(asked);
  await expect(page).toHaveURL(recipeUrl);
  await expect(page.getByText(t.recipe.archived)).toBeVisible();
  await expect(link(page)).toHaveCount(0);

  await page.goto(`/?planen=${crypto.randomUUID()}`);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(t.week.current);
  await expect(sheet(page)).toHaveCount(0);
});

test("once all ingredients are checked, the recipe can be planned", async ({ page }) => {
  await page.goto(`${recipeUrl}/pruefen`);
  await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
  await expect(page.getByRole("link", { name: t.review.toRecipe })).toHaveAttribute("href", recipeUrl);
  await link(page).click();
  await expect(sheet(page)).toHaveAccessibleName(/Älplermagronen/);
});

test("the end of the check stays inside a small phone with large text", async ({ page }) => {
  await lookThrough(page, { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200 });
  await page.goto(`${recipeUrl}/pruefen`);
  await expect(link(page)).toBeVisible();
  const edges = (name: string) => page.getByRole("link", { name, exact: true }).evaluate((button) => {
    const [own, section] = [button.getBoundingClientRect(), button.closest("section")!.getBoundingClientRect()];
    return own.left >= section.left && own.right <= section.right && section.right <= innerWidth;
  });
  for (const name of [t.recipe.plan, t.review.toRecipe]) expect(await edges(name)).toBe(true);
});
