import { expect, test } from "@playwright/test";
import type { Slot } from "@/domain/meal";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { startWeek, WEEK_URL } from "./pretended-week";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";
import { dayOf, toggleOf } from "./week-page";

// What can be seen of a week in which it is Thursday, with days that are over and days to come.

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", baseURL: WEEK_URL });

const t = messages["de-CH"];
const on = (day: number) => `2027-01-${day}`;
const WEEK = [11, 12, 13, 14, 15, 16, 17].map(on);
/** Most dishes have a name of one line. */
const NAMES: Partial<Record<RecipeName, string>> = {
  magronen: "Älplermagronen mit Apfelschnitzen", ofengemuese: "Ofengemüse mit Feta", stroganoff: "Rindsragout mit Kartoffeln", waehe: "Lauchwähe",
};

let app: Awaited<ReturnType<typeof startWeek>>;
test.beforeAll(async () => {
  app = await startWeek({});
});
test.afterAll(() => app?.stop());

test.beforeEach(async ({ page }) => {
  const { ctx, anna, beat, mia } = await createKitchen();
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true`;
  const recipes = await cookbook(ctx);
  for (const [recipe, title] of Object.entries(NAMES)) await db`update recipe set title = ${title} where id = ${recipes[recipe as RecipeName]}`;
  const cook = (day: number, recipe: RecipeName, { slot = "abendessen", eaters = [anna, beat, mia], guests = 0, servings }: { slot?: Slot; eaters?: string[]; guests?: number; servings?: number } = {}) =>
    saveMeal(ctx, { type: "recipe", date: on(day), slot, recipeId: recipes[recipe], eaters, guests, servingsToCook: servings ?? eaters.length + guests });
  // So that there is a week to take over.
  await saveMeal(ctx, { type: "note", date: "2027-01-05", slot: "abendessen", text: "Fondue bei Oma", eaters: [] });
  await cook(11, "suppe");
  await cook(12, "curry");
  await cook(13, "ofengemuese");
  const magronen = await cook(14, "magronen", { servings: 4 });
  await cook(14, "muesli", { slot: "fruehstueck", eaters: [anna, mia] });
  await cook(15, "dal", { eaters: [anna, beat] });
  await saveMeal(ctx, { type: "leftover", date: on(15), slot: "mittagessen", sourceMealId: magronen, shares: { [beat]: 2500 } });
  await cook(16, "stroganoff", { guests: 2 });
  await cook(17, "waehe", { slot: "mittagessen" });
  await app.setTime("2027-01-14T10:00:00+01:00", [page.context()]);
  await signIn({ page, t });
  await expect(toggleOf(page, on(14))).toHaveAttribute("aria-expanded", "true");
  await page.waitForLoadState("networkidle");
});

test("a phone shows all seven days at once, with today open", async ({ page }) => {
  const navigation = (await page.getByRole("banner").boundingBox())!;
  const boxes = await Promise.all(WEEK.map(async (date) => (await dayOf(page, date).boundingBox())!));
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(boxes[0]!.y).toBeGreaterThan(0);
  expect(boxes.at(-1)!.y + boxes.at(-1)!.height).toBeLessThanOrEqual(navigation.y);
});
