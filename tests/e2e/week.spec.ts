import { expect, type Page, type Route, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed, type RecipeName } from "./swiss-week";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** Next week, so that every day of it lies ahead whenever the tests run. */
const monday = addDays(mondayOf(todayInZurich()), 7);
const weekUrl = `/?woche=${monday}`;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
  recipes = await cookbook(kitchen.ctx);
});

const open = async (page: Page, url = weekUrl) => {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(url);
};
const day = (page: Page, name: string) => page.getByRole("region", { name });
const sheet = (page: Page) => page.getByRole("dialog");
const meal = (page: Page, name: RegExp) => page.getByRole("region").getByRole("button", { name });
const cook = (recipe: RecipeName, eaters: string[], more: { date?: string; slot?: Slot; servingsToCook?: number } = {}) =>
  saveMeal(kitchen.ctx, {
    type: "recipe", date: monday, slot: "abendessen", recipeId: recipes[recipe], eaters, guests: 0, servingsToCook: eaters.length, ...more,
  });

test("a household of one sees neither names nor who eats", async ({ page }) => {
  await db`delete from person where id <> ${kitchen.anna}`;
  await cook("magronen", [kitchen.anna]);
  await open(page);
  await expect(meal(page, /Älplermagronen/)).toHaveAccessibleName("Abendessen Älplermagronen mit Apfelmus");
  // Without a goal, the number stands alone. It is there twice, for a phone with its unit, and for the columns without.
  await expect(day(page, "Montag").getByRole("definition")).toHaveText(/^(\d+) kcal\1 \d+ g Protein$/);
  await meal(page, /Älplermagronen/).click();
  await expect(sheet(page).getByRole("group", { name: t.plan.yours })).toBeVisible();
  await expect(sheet(page).getByText(t.plan.automatic)).toHaveCount(0);
});

test("a day says once why its figures are incomplete, and in the columns only the viewer reads the nutrients", async ({ page }) => {
  await db`update person set goals_visible = true`;
  await cook("waehe", [kitchen.anna, kitchen.beat, kitchen.mia]);
  await open(page);
  const monday = day(page, "Montag");
  const nutrients = monday.getByText(/^mind\. \d+ g Protein$/).filter({ visible: true });
  await expect(nutrients).toHaveCount(3);
  await expect(monday.getByText(fill(t.week.missing.one, { count: 1 }))).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(nutrients).toHaveCount(1);
  await expect(monday.getByRole("definition").first()).toContainText((await nutrients.textContent())!);
  await expect(monday.getByText(fill(t.week.missing.one, { count: 1 }))).toHaveCount(1);
});

test("a recipe without servings says what is missing and where to enter it", async ({ page }) => {
  await cook("magronen", [kitchen.anna, kitchen.beat]);
  await db`update recipe set servings = null where id = ${recipes.magronen}`;
  await open(page);
  await expect(meal(page, /Älplermagronen/)).toContainText(t.week.noServings);
  await meal(page, /Älplermagronen/).click();
  await expect(sheet(page).getByText(t.plan.servingsGone)).toBeVisible();
  await expect(sheet(page).getByRole("link", { name: t.plan.enterServings })).toHaveAttribute("href", `/rezepte/${recipes.magronen}/pruefen`);
  await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toBeDisabled();
  await expect(sheet(page).getByRole("group", { name: t.plan.cook })).toHaveCount(0);
  // Moving and deleting stay possible.
  await sheet(page).getByRole("button", { name: t.plan.changeWhen }).click();
  await expect(sheet(page).getByRole("radio", { name: /Dienstag/ })).toBeEnabled();
  await expect(sheet(page).getByRole("button", { name: t.plan.remove })).toBeVisible();
});

test("a day that is over tells what was eaten, and not what is planned", async ({ page }) => {
  const yesterday = addDays(todayInZurich(), -1);
  await cook("magronen", [kitchen.anna], { date: yesterday });
  await cook("curry", [kitchen.anna], { date: monday });
  await open(page, `/?woche=${yesterday}`);
  const total = (words: string) => page.getByRole("heading", { level: 3, name: words, exact: true });
  await expect(total("Gegessen")).toBeVisible();
  await page.goto(weekUrl);
  await expect(total("Geplant")).toBeVisible();
  await expect(total("Gegessen")).toHaveCount(0);
});

test("an archived recipe stays in the plan and can still be changed", async ({ page }) => {
  await cook("magronen", [kitchen.anna, kitchen.beat]);
  await db`update recipe set archived_at = now() where id = ${recipes.magronen}`;
  await open(page);
  await meal(page, /Älplermagronen/).click();
  await sheet(page).getByRole("button", { name: t.plan.moreGuests }).click();
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(meal(page, /Älplermagronen/)).toContainText("1 Gast");
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: /Älplermagronen/ })).toHaveCount(0);
});

test("another recipe takes the planned leftovers along, and says so before", async ({ page }) => {
  const dish = await cook("magronen", [kitchen.anna, kitchen.beat], { servingsToCook: 4 });
  await saveMeal(kitchen.ctx, { type: "leftover", date: addDays(monday, 1), slot: "mittagessen", sourceMealId: dish, shares: { [kitchen.anna]: 2500 } });
  await open(page);
  await day(page, "Montag").getByRole("button", { name: /Älplermagronen/ }).click();
  await sheet(page).getByRole("button", { name: t.plan.chooseAgain }).click();
  // It can only become another dish.
  await expect(sheet(page).getByRole("button", { name: t.plan.note, exact: true })).toHaveCount(0);
  await sheet(page).getByRole("button", { name: /Kürbissuppe/ }).click();
  await expect(sheet(page).getByText(fill(t.plan.leftoversFollow, { when: "Dienstag, Mittagessen" }))).toBeVisible();
  await expect(sheet(page).getByRole("group", { name: t.plan.cook })).toContainText("4");
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(day(page, "Dienstag").getByRole("button", { name: /Kürbissuppe/ })).toContainText("Rest vom Montag");
});

test("coming back after a while shows what others have planned, and keeps an open form", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await sheet(page).getByRole("button", { name: t.plan.note, exact: true }).click();
  await sheet(page).getByLabel(t.plan.noteText).fill("Fondue bei Oma");
  await cook("curry", [kitchen.beat], { date: addDays(monday, 2) });
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const onWednesday = page.locator("section", { hasText: "Mittwoch" });
  await comeBack();
  await page.clock.fastForward("02:00");
  await comeBack();
  await expect(onWednesday).toContainText("Pouletcurry");
  await expect(sheet(page).getByLabel(t.plan.noteText)).toHaveValue("Fondue bei Oma");
});

test("without a connection, the recipes can be loaded again", async ({ page }) => {
  await open(page);
  await page.route("**/plan/auswahl*", (route) => route.abort());
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.plan.choicesFailed);
  await page.unroute("**/plan/auswahl*");
  await sheet(page).getByRole("button", { name: t.plan.tryAgain }).click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
});

test("recipes that do not come can be loaded again after ten seconds", async ({ page }) => {
  await open(page);
  const asked: Route[] = [];
  await page.route("**/plan/auswahl*", (route) => void asked.push(route));
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.plan.choicesFailed, { timeout: 12_000 });
  await sheet(page).getByRole("button", { name: t.plan.tryAgain }).click();
  // Something happens at once, and not only with the answer.
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  await expect.poll(() => asked.length).toBe(2);
  await asked[1]!.continue();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
});

test("the focus stays on the day when its meal is gone", async ({ page }) => {
  await cook("magronen", [kitchen.anna]);
  await open(page);
  await meal(page, /Älplermagronen/).click();
  await sheet(page).getByRole("button", { name: t.plan.remove }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.plan.remove }).click();
  await expect(meal(page, /Älplermagronen/)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Älplermagronen" })).toBeVisible();
  await expect(page.getByRole("button", { name: fill(t.week.add, { day: "Montag" }) })).toBeFocused();
});

test("the keyboard of a phone covers neither the results nor the button", async ({ page }) => {
  await open(page);
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  // As on an iPhone, where only the visual viewport gets smaller.
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "height", { value: innerHeight - 336 });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  const edge = 844 - 336;
  const bottomOf = (name: string | RegExp) =>
    sheet(page).getByRole("button", { name }).first().evaluate((element) => element.getBoundingClientRect().bottom);
  await expect.poll(() => bottomOf(t.plan.note)).toBeLessThanOrEqual(edge);
  await sheet(page).getByRole("searchbox").fill("suppe");
  await expect(sheet(page).getByRole("button", { name: /Curry/i })).toHaveCount(0);
  expect(await bottomOf(/Kürbissuppe/)).toBeLessThanOrEqual(edge);
  await sheet(page).getByRole("button", { name: /Kürbissuppe/ }).click();
  await expect.poll(() => bottomOf(t.plan.submit)).toBeLessThanOrEqual(edge);
});

test("a week with sixty meals stays small", async ({ page }) => {
  const { anna, beat, mia, ctx } = kitchen;
  const names = Object.keys(recipes).filter((name) => name !== "schnitten") as RecipeName[];
  const banana = await foodNamed("Banane");
  for (let i = 0; i < 60; i++) {
    const place = { date: addDays(monday, i % 7), slot: (["fruehstueck", "mittagessen", "snack", "abendessen"] as const)[i % 4]! };
    if (i % 5 === 0) await saveMeal(ctx, { ...place, type: "food", foodId: banana, gramsByPerson: { [anna]: 120, [mia]: 90 } });
    else await cook(names[i % names.length]!, [anna, beat, mia], place);
  }
  await open(page);
  await expect(page.getByRole("region").getByRole("button", { name: /Banane/ })).toHaveCount(12);
  const response = await page.request.get(weekUrl);
  // Of the page itself, before it is compressed to about a tenth.
  expect((await response.body()).length).toBeLessThan(250_000);
});
