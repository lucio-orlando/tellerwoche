import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { saveMeal } from "@/server/plan";
import { archiveRecipe } from "@/server/recipes";
import { db } from "./db";
import { everywhere, type Visit } from "./everywhere";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook, planWeek } from "./swiss-week";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 600_000 });

const thisMonday = mondayOf(todayInZurich());
const monday = addDays(thisMonday, 7);
const sheet = (page: Page) => page.getByRole("dialog");

test("taking over a week looks right", async ({ browser }) => {
  const kitchen = await createKitchen();
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true`;
  const recipes = await cookbook(kitchen.ctx);
  await planWeek(kitchen, recipes, thisMonday);
  const fondue = () => saveMeal(kitchen.ctx, { type: "note", date: addDays(monday, 1), slot: "abendessen", text: "Fondue bei Oma", eaters: [] });
  const openSheet = async ({ page, t }: Visit) => {
    await page.getByRole("button", { name: t.takeOver.title }).click();
    await expect(sheet(page).getByRole("checkbox").first()).toBeVisible();
  };
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await db`delete from planned_meal where date >= ${monday}`;
    await db`update recipe set archived_at = null`;
    await signIn(visit);
    await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
    await page.goto(`/?woche=${monday}`);
    await expect(page.getByRole("heading", { level: 1, name: t.week.next })).toBeVisible();
    await check("take-over-empty-week");
    await openSheet(visit);
    await check("take-over");
    await sheet(page).getByRole("button", { name: /\d/ }).click();
    await expect(page.getByRole("button", { name: t.takeOver.undo })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    await check("take-over-done");
    // The offer stays while a meal is changed, below what is said about that.
    await openDay(page, monday);
    await page.locator("[data-week]").getByRole("button", { name: /Kürbissuppe/ }).click();
    await sheet(page).getByRole("button", { name: t.plan.cookMore }).click();
    await sheet(page).getByRole("button", { name: t.actions.save }).click();
    await expect(sheet(page)).toHaveCount(0);
    await check("take-over-done-and-changed");
    await page.getByRole("button", { name: t.takeOver.undo }).click();
    await expect(page.getByText(t.takeOver.undone)).toBeVisible();
    await db`delete from planned_meal where date >= ${monday}`;

    // Something is planned already, a recipe is archived, and somebody leaves out the dish that a leftover is from.
    await fondue();
    await archiveRecipe(kitchen.ctx, recipes.lachs);
    await page.reload();
    await openSheet(visit);
    await sheet(page).getByRole("checkbox").nth(1).uncheck();
    await check("take-over-beside");
    await db`update planned_meal set version = version + 1 where date < ${monday}`;
    await sheet(page).getByRole("button", { name: /\d/ }).click();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.takeOverChanged);
    await expect(sheet(page).getByRole("checkbox").first()).toBeVisible();
    await check("take-over-changed");
    await sheet(page).getByRole("button", { name: t.actions.close }).click();
    await expect(sheet(page)).toHaveCount(0);
    // Above the days, also of a week that is planned already.
    await page.getByRole("button", { name: t.takeOver.title }).scrollIntoViewIfNeeded();
    await check("take-over-planned-week");
  });
});

test("a week that is partly over looks right", async ({ browser }) => {
  const kitchen = await createKitchen();
  await planWeek(kitchen, await cookbook(kitchen.ctx), addDays(thisMonday, -7));
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("heading", { level: 1, name: t.week.current })).toBeVisible();
    await page.getByRole("button", { name: t.takeOver.title }).click();
    await expect(sheet(page).getByText(t.week.last)).toBeVisible();
    await check("take-over-today");
  });
});
