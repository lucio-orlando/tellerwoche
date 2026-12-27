import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { chooseInMenu } from "./meal-page";
import { createKitchen } from "./recipes";
import { cookbook } from "./swiss-week";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** Next week, so that every day of it lies ahead whenever the tests run. */
const monday = addDays(mondayOf(todayInZurich()), 7);
const [tuesday, wednesday, thursday] = [1, 2, 3].map((days) => addDays(monday, days)) as [string, string, string];
const weekUrl = `/?woche=${monday}`;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Awaited<ReturnType<typeof cookbook>>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  const { anna, beat } = kitchen;
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true where id = ${anna}`;
  await db`update person set goal_kcal = 3000, goals_visible = true where id = ${beat}`;
  recipes = await cookbook(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const day = (page: Page, name: string) => page.getByRole("region", { name });
const addTo = (page: Page, name: string) => page.getByRole("button", { name: fill(t.week.add, { day: name }) });
const editor = (page: Page) => page.getByRole("dialog");
const press = (scope: Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: typeof name === "string" }).click();
const portionOf = (page: Page, name: string) => editor(page).getByRole("checkbox", { name });
const dish = { type: "recipe" as const, slot: "abendessen" as const, guests: 0 };

/** Plans a dish for Anna and Beat on Tuesday evening, without the screen. */
const planTuesday = (more: { servingsToCook?: number } = {}) =>
  saveMeal(kitchen.ctx, { ...dish, date: tuesday, recipeId: recipes.magronen, eaters: [kitchen.anna, kitchen.beat], servingsToCook: 2, ...more });

test("a meal with the usual settings takes at most four taps", async ({ page }) => {
  await page.goto(weekUrl);
  await page.evaluate(() => {
    const count = () => (document.documentElement.dataset.taps = String(Number(document.documentElement.dataset.taps ?? 0) + 1));
    addEventListener("click", count, { capture: true });
  });
  await addTo(page, "Dienstag").tap();
  await editor(page).getByRole("button", { name: /Älplermagronen/ }).tap();
  // The list is gone, and the focus must not go with it.
  await expect(editor(page)).toBeFocused();
  await editor(page).getByRole("button", { name: t.plan.submit }).tap();
  await expect(day(page, "Dienstag").getByRole("button", { name: /Abendessen.*Älplermagronen/ })).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
  const taps = Number(await page.evaluate(() => document.documentElement.dataset.taps));
  expect(taps).toBeGreaterThan(0);
  expect(taps).toBeLessThanOrEqual(4);
  // Everybody eats, nobody is a guest, and there is one serving for each.
  const [meal] = await db`select slot, servings_to_cook::float as cooked, guests, shares_by_hand from planned_meal`;
  expect(meal).toEqual({ slot: "abendessen", cooked: 3, guests: 0, shares_by_hand: false });
});

test("plan a dish for two, share it by hand, plan the leftover and delete both", async ({ page }) => {
  await page.goto(weekUrl);
  await addTo(page, "Dienstag").click();
  await press(editor(page), /Älplermagronen/);
  await portionOf(page, "Mia").uncheck();
  await press(editor(page), t.plan.submit);
  await expect(editor(page)).toHaveCount(0);
  const onTuesday = day(page, "Dienstag");
  await expect(onTuesday).toContainText("Anna und Beat", { useInnerText: true });
  await expect(onTuesday.getByText(/von 2’000 kcal/)).toBeVisible();
  await expect(onTuesday.getByText(/von 3’000 kcal/)).toBeVisible();

  // By hand: Beat gets less, which is left over, and the app offers to divide again.
  await onTuesday.getByRole("button", { name: /Älplermagronen/ }).click();
  await expect(portionOf(page, "Beat")).toHaveAccessibleDescription(/1\.2 Portionen · [\d’]+ kcal/);
  await expect(editor(page).getByRole("button", { name: t.plan.divideAgain })).toHaveCount(0);
  await press(editor(page), fill(t.plan.less, { name: "Beat" }));
  await press(editor(page), fill(t.plan.less, { name: "Beat" }));
  await expect(portionOf(page, "Beat")).toHaveAccessibleDescription(/0\.75 Portionen · /);
  await expect(portionOf(page, "Anna")).toHaveAccessibleDescription(/0\.8 Portionen · /);
  await expect(editor(page).getByText(/bleib(t|en) übrig/)).toBeVisible();
  await expect(editor(page).getByRole("button", { name: t.plan.divideAgain })).toBeVisible();
  await press(editor(page), t.actions.save);
  await expect(editor(page)).toHaveCount(0);
  await expect(onTuesday).toContainText("übrig", { useInnerText: true });

  await onTuesday.getByRole("button", { name: /Älplermagronen/ }).click();
  await press(editor(page), t.plan.planLeftover);
  await portionOf(page, "Anna").uncheck();
  await press(editor(page), t.plan.submit);
  await expect(editor(page)).toHaveCount(0);
  const leftover = day(page, "Mittwoch").getByRole("button", { name: /Älplermagronen/ });
  await expect(leftover).toContainText("Rest vom Dienstag");

  await openDay(page, tuesday);
  await onTuesday.getByRole("button", { name: /Älplermagronen/ }).click();
  await chooseInMenu(page, t, t.plan.remove);
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Mittwoch, Abendessen");
  await press(question, t.actions.cancel);
  await chooseInMenu(page, t, t.plan.remove);
  await press(question, t.plan.removeAll);
  await expect(editor(page)).toHaveCount(0);
  await openDay(page, wednesday);
  await expect(leftover).toHaveCount(0);
  expect(await db`select id from planned_meal`).toEqual([]);
});

test("dividing automatically again gives back what the app had suggested", async ({ page }) => {
  await planTuesday();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).click();
  const before = await portionOf(page, "Anna").evaluate((box) => document.getElementById(box.getAttribute("aria-describedby")!)!.textContent);
  await press(editor(page), fill(t.plan.moreFromOthers, { name: "Anna" }));
  await expect(portionOf(page, "Anna")).toHaveAccessibleDescription(/1 Portion · /);
  await press(editor(page), t.actions.save);
  await expect(editor(page)).toHaveCount(0);
  expect(await db`select shares_by_hand from planned_meal`).toEqual([{ shares_by_hand: true }]);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).click();
  await press(editor(page), t.plan.divideAgain);
  await expect(portionOf(page, "Anna")).toHaveAccessibleDescription(before!);
  await press(editor(page), t.actions.save);
  await expect(editor(page)).toHaveCount(0);
  expect(await db`select shares_by_hand from planned_meal`).toEqual([{ shares_by_hand: false }]);
});

test("guests and more servings change what is left over", async ({ page }) => {
  await planTuesday();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).click();
  await press(editor(page), t.plan.moreGuests);
  await expect(editor(page).getByText(t.plan.remainsNothing)).toBeVisible();
  await press(editor(page), t.plan.cookMore);
  await expect(editor(page).getByText("1 Portion bleibt übrig")).toBeVisible();
  await press(editor(page), t.actions.save);
  await expect(day(page, "Dienstag")).toContainText("1 Gast", { useInnerText: true });
  await expect(day(page, "Dienstag")).toContainText("1 Portion übrig", { useInnerText: true });
  const [meal] = await db`select servings_to_cook::float as cooked, guests, guest_share, leftover_share from planned_meal`;
  expect(meal).toEqual({ cooked: 4, guests: 1, guest_share: 2500, leftover_share: 2500 });
});

test("a meal moves to another day and slot with the keyboard alone", async ({ page }) => {
  await planTuesday();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).press("Enter");
  await editor(page).getByRole("button", { name: t.plan.menu }).press("Enter");
  await page.getByRole("menuitem", { name: t.plan.changeWhen }).press("Enter");
  await editor(page).getByRole("radio", { name: /Dienstag/ }).press("ArrowRight");
  await expect(editor(page).getByRole("radio", { name: /Mittwoch/ })).toBeChecked();
  await editor(page).getByRole("radio", { name: t.slots.abendessen }).press("ArrowLeft");
  await editor(page).getByRole("radio", { name: t.slots.snack }).press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toHaveCount(0);
  await expect(day(page, "Mittwoch").getByRole("button", { name: /Mittagessen.*Älplermagronen/ })).toBeVisible();
  await openDay(page, tuesday);
  await expect(day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Mittwoch, Mittagessen" })).toBeVisible();
});

test("a food for one person and a note count as they should", async ({ page }) => {
  await page.goto(weekUrl);
  await addTo(page, "Donnerstag").click();
  await press(editor(page), t.plan.food);
  await editor(page).getByRole("combobox").fill("banane");
  await editor(page).getByRole("option", { name: "Banane" }).first().click();
  await expect(portionOf(page, "Anna")).toBeChecked();
  await expect(portionOf(page, "Beat")).not.toBeChecked();
  await editor(page).getByLabel(fill(t.plan.gramsFor, { name: "Anna" })).fill("0");
  await press(editor(page), t.plan.submit);
  await expect(editor(page).getByRole("alert")).toHaveText(t.errors.invalidGrams);
  await editor(page).getByLabel(fill(t.plan.gramsFor, { name: "Anna" })).fill("150");
  await press(editor(page), t.plan.submit);
  await expect(day(page, "Donnerstag").getByRole("button", { name: /Banane/ })).toBeVisible();

  await addTo(page, "Donnerstag").click();
  await editor(page).getByRole("searchbox").fill("Fondue bei Oma");
  await press(editor(page), fill(t.plan.asNote, { search: "Fondue bei Oma" }));
  await press(editor(page), t.plan.submit);
  await expect(day(page, "Donnerstag").getByRole("button", { name: /Fondue bei Oma/ })).toBeVisible();
  // Nobody knows what the fondue has, so no total looks complete.
  await expect(day(page, "Donnerstag").getByText(/mind\. \d+ von 2’000 kcal/)).toBeVisible();
  await expect(day(page, "Donnerstag").getByText("1 Mahlzeit nicht gezählt").first()).toBeVisible();
  expect(await db`select grams from meal_share where grams is not null`).toEqual([{ grams: 150 }]);
  expect(await db`select date::text from planned_meal where type = 'note'`).toEqual([{ date: thursday }]);
});

test("somebody else's change is not overwritten without a word", async ({ page }) => {
  const id = await planTuesday();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).click();
  await press(editor(page), t.plan.moreGuests);
  await planTuesdayAgain(id, { servingsToCook: 6 });
  await press(editor(page), t.actions.save);
  await expect(editor(page).getByRole("alert")).toHaveText(t.errors.mealConflict);
  await expect(editor(page).getByText("6 Portionen")).toBeVisible();
  await expect(editor(page).getByRole("group", { name: t.plan.guests })).toContainText("1");
  await press(editor(page), t.plan.loadStored);
  await expect(editor(page).getByRole("group", { name: t.plan.guests })).toContainText("0");
  await expect(editor(page).getByRole("group", { name: t.plan.cook })).toContainText("6");

  // Saving again on purpose replaces it, also if somebody has deleted the meal.
  await press(editor(page), t.plan.moreGuests);
  await db`delete from planned_meal where id = ${id}`;
  await press(editor(page), t.actions.save);
  await expect(editor(page).getByRole("alert")).toHaveText(t.errors.mealGone);
  await press(editor(page), t.actions.save);
  await expect(editor(page)).toHaveCount(0);
  expect(await db`select guests from planned_meal`).toEqual([{ guests: 1 }]);
});

const planTuesdayAgain = (id: string, change: { servingsToCook: number }) =>
  saveMeal(kitchen.ctx, { ...dish, id, version: 1, date: tuesday, recipeId: recipes.magronen, eaters: [kitchen.anna, kitchen.beat], ...change });

test("the address holds the week, and back, reload and today work", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  await page.getByRole("link", { name: t.week.forward }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.week.next })).toBeVisible();
  await expect(page).toHaveURL(weekUrl);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: t.week.next })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  // Any day will do, and nonsense shows this week.
  await page.goto(`/?woche=${wednesday}`);
  await expect(page.getByRole("heading", { level: 1, name: t.week.next })).toBeVisible();
  await page.goto("/?woche=2026-02-31");
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  await page.goto(weekUrl);
  await page.getByRole("link", { name: t.week.today, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /heute/ })).toBeInViewport();
});

test("hidden goals stay hidden", async ({ browser }) => {
  await db`update person set goal_kcal = 23471, goal_protein = 1733, goals_visible = false where id = ${kitchen.anna}`;
  await planTuesday();
  const context = await browser.newContext({ locale: "de-CH", baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  const sent: Promise<string>[] = [];
  page.on("response", (response) => {
    if (["document", "fetch"].includes(response.request().resourceType())) sent.push(response.text().catch(() => ""));
  });
  await signIn({ page, t }, member);
  await expect(page).toHaveURL("/");
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await expect(day(page, "Dienstag").getByText(/3’000 kcal/)).toBeVisible();
  // Of nobody else.
  await expect(day(page, "Dienstag").getByRole("term")).toHaveText(["Beat"]);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).click();
  // Neither the goal nor what her portion has.
  await expect(portionOf(page, "Anna")).toHaveAccessibleDescription(/^[^·]*Portion(en)?$/);
  await expect(portionOf(page, "Beat")).toHaveAccessibleDescription(/Portion(en)? · [\d’]+ kcal$/);
  // How it will be divided depends on the hidden goal, so nobody guesses before it is saved.
  await portionOf(page, "Mia").check();
  await expect(editor(page).getByText(t.plan.dividedLater)).toBeVisible();
  await expect(portionOf(page, "Beat")).toHaveAccessibleDescription("");
  await press(editor(page), t.actions.save);
  await expect(editor(page)).toHaveCount(0);
  await day(page, "Dienstag").getByRole("button", { name: /Älplermagronen/ }).click();
  await expect(portionOf(page, "Beat")).toHaveAccessibleDescription(/Portion/);
  const everything = (await Promise.all(sent)).join("\n");
  expect(everything).toContain("3000");
  expect(everything).not.toMatch(/(?<!\w)(23471|1733)(?!\w)/);
  await context.close();
});
