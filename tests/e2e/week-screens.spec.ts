import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill, formatDate } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { correctMeal } from "@/server/correct-meal";
import { setMealStatus } from "@/server/meal-status";
import { db } from "./db";
import { everywhere, type Visit } from "./everywhere";
import { foodIn } from "./foods";
import { signIn } from "./household";
import { chooseInMenu, openMenu } from "./meal-page";
import { createKitchen } from "./recipes";
import { cookbook, planWeek } from "./swiss-week";
import { dayOf, openDay } from "./week-page";

test.describe.configure({ timeout: 300_000 });

const monday = mondayOf(todayInZurich());
let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
  const { anna, beat, mia } = kitchen;
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true where id = ${anna}`;
  await db`update person set goal_kcal = 2600, goal_protein = 130, goals_visible = true where id = ${beat}`;
  await db`update person set goals_visible = true where id = ${mia}`;
});

const nameOfDay = (day: string, { t }: Visit) => {
  const locale = LOCALES.find((known) => messages[known] === t)!;
  return formatDate(new Date(`${day}T12:00:00Z`), locale, { weekday: "long" });
};
const sheet = (page: Page) => page.getByRole("dialog");
/** On a phone, past days are closed. */
const addTo = async (visit: Visit, weekday: number) => {
  await openDay(visit.page, addDays(monday, weekday));
  await visit.page.getByRole("button", { name: fill(visit.t.week.add, { day: nameOfDay(addDays(monday, weekday), visit) }) }).click();
};
/** The one that is the main dish of its day. */
const openMeal = async ({ page }: Visit, weekday: number, name: RegExp) => {
  await openDay(page, addDays(monday, weekday));
  await dayOf(page, addDays(monday, weekday)).getByRole("button", { name }).first().click();
};
/** For a day that is over, it is in sight. */
const skip = async ({ page, t }: Visit, weekday: number) => {
  if (addDays(monday, weekday) < todayInZurich()) await sheet(page).getByRole("button", { name: t.week.skipped }).click();
  else await chooseInMenu(page, t, t.plan.skip);
};
const close = async ({ page, t }: Visit) => {
  await page.getByRole("button", { name: t.actions.close }).click();
  await expect(sheet(page)).toHaveCount(0);
};

test("the week and everything that plans a meal look right", async ({ browser }) => {
  const recipes = await cookbook(kitchen.ctx);
  await planWeek(kitchen, recipes, monday);
  const [waehe] = await db`select id from planned_meal where recipe_id = ${recipes.waehe}`;
  const cooked = waehe!.id as string;
  await setMealStatus(kitchen.ctx, cooked, "cooked", { version: 1, removeLeftovers: false });
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await check("week");

    await addTo(visit, 4);
    await expect(sheet(page).getByRole("button", { name: /Stroganoff/ }).first()).toBeVisible();
    await expect(sheet(page).getByRole("link", { name: /Omas Käseschnitten/ })).toBeAttached();
    await page.waitForLoadState("networkidle");
    await check("plan-choose");
    await sheet(page).getByRole("searchbox").fill("Raclette bei Nina");
    await expect(sheet(page).getByText(fill(t.plan.nothing, { search: "Raclette bei Nina" }))).toBeVisible();
    await check("plan-nothing");
    await sheet(page).getByRole("button", { name: fill(t.plan.asNote, { search: "Raclette bei Nina" }) }).click();
    // At the end of a week, the day is over, and the question is another one.
    await expect(sheet(page).getByRole("textbox")).toHaveValue("Raclette bei Nina");
    await check("plan-note");
    await sheet(page).getByRole("button", { name: t.plan.chooseAgain }).click();
    await sheet(page).getByRole("button", { name: t.plan.food, exact: true }).click();
    await sheet(page).getByRole("combobox").fill(foodIn(t, "Banane").toLowerCase());
    await expect(sheet(page).getByRole("option", { name: foodIn(t, "Banane") }).first()).toBeVisible();
    await check("plan-find-food");
    await sheet(page).getByRole("option", { name: foodIn(t, "Banane") }).first().click();
    await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toBeChecked();
    await check("plan-food");
    await close(visit);

    await openMeal(visit, 6, /Stroganoff/);
    await openMenu(page, t);
    await check("plan-menu");
    await page.keyboard.press("Escape");
    await sheet(page).getByRole("button", { name: fill(t.plan.less, { name: "Anna" }) }).click();
    await expect(sheet(page).getByRole("button", { name: t.plan.divideAgain })).toBeVisible();
    await check("plan-recipe");
    await close(visit);
    await openMeal(visit, 5, /Älplermagronen/);
    await sheet(page).getByRole("button", { name: t.plan.planLeftover }).click();
    await expect(sheet(page).getByRole("button", { name: t.plan.submit })).toBeVisible();
    await check("plan-leftover");
    await close(visit);

    await openMeal(visit, 1, /Pouletcurry/);
    await chooseInMenu(page, t, t.plan.remove);
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await check("plan-remove");
    await page.getByRole("alertdialog").getByRole("button", { name: t.actions.cancel }).click();
    // It has a leftover on the next day.
    await skip(visit, 1);
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await check("plan-skip");
    await page.getByRole("alertdialog").getByRole("button", { name: t.actions.cancel }).click();
    await close(visit);

    // Cooked already, and changed again.
    await openMeal(visit, 2, /Lauchwähe/);
    await sheet(page).getByRole("button", { name: t.plan.moreGuests }).click();
    await expect(sheet(page).getByText(t.correction.recalculated)).toBeVisible();
    await check("plan-cooked");
    const [now] = await db`select version, servings_to_cook::float as servings from planned_meal where id = ${cooked}`;
    await correctMeal(kitchen.ctx, {
      id: cooked, version: now!.version, type: "recipe", date: addDays(monday, 2), slot: "abendessen", recipeId: recipes.waehe, eaters: [kitchen.anna],
      guests: 0, servingsToCook: now!.servings === 4 ? 6 : 4,
    });
    await sheet(page).getByRole("button", { name: t.actions.save }).click();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealConflict);
    await check("plan-conflict");
  });
});

test("an empty week, and one without recipes, look right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await db`truncate recipe cascade`;
    await signIn(visit);
    await expect(page.getByRole("heading", { name: t.week.noRecipesTitle })).toBeVisible();
    await check("week-without-recipes");
    await cookbook(kitchen.ctx);
    await page.goto(`/?woche=${addDays(monday, 7)}`);
    await expect(page.getByRole("button", { name: fill(t.week.add, { day: nameOfDay(monday, visit) }) })).toBeVisible();
    await check("week-empty");
  });
});

test("ten people with long names fit into the week and the sheet", async ({ browser }) => {
  const names = ["Maximiliane-Theodora", "Grossmutter Elisabeth", "Luca", "Noémie", "Elio", "Lea", "Tim"];
  await db`insert into person ${db(names.map((name) => ({ household_id: kitchen.ctx.householdId, name, role: "member", goals_visible: true, goal_kcal: 1800 })))}`;
  const everybody = (await db`select id from person order by created_at`).map(({ id }) => id as string);
  await planWeek({ ...kitchen, everybody }, await cookbook(kitchen.ctx), monday);
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await check("week-of-ten");
    await openMeal(visit, 5, /Älplermagronen/);
    await expect(sheet(page).getByRole("checkbox")).toHaveCount(10);
    await check("plan-for-ten");
  });
});
