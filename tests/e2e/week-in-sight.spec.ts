import { expect, type Page, test } from "@playwright/test";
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

/** Why what has the focus cannot be seen as a whole. Null once the focus has left the days. */
const whatHides = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement as HTMLElement;
    if (!focused.closest("[data-week]") || focused.closest("[data-week] > header")) return null;
    // The button of a band is as large as the band, and so is its ring.
    const box = (getComputedStyle(focused, "::after").position === "absolute" ? focused.offsetParent! : focused).getBoundingClientRect();
    const bars = [...document.querySelectorAll("header")].filter((bar) => /sticky|fixed/.test(getComputedStyle(bar).position)).map((bar) => bar.getBoundingClientRect());
    const isHidden = box.top < 0 || box.bottom > innerHeight || bars.some(({ top, bottom }) => box.top < bottom - 0.5 && box.bottom > top + 0.5);
    return { name: focused.textContent, isHidden, place: isHidden ? [box.top, box.bottom, ...bars.flatMap(({ top, bottom }) => [top, bottom])].map(Math.round) : [] };
  });

for (const [width, height] of [[390, 844], [390, 560], [640, 400], [960, 600]] as const) {
  test(`whatever has the focus of the keyboard is in sight on ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const seen = { Tab: 0, "Shift+Tab": 0 };
    await page.locator("[data-week] > header a").filter({ visible: true }).last().focus();
    for (const key of ["Tab", "Shift+Tab"] as const) {
      await page.keyboard.press(key);
      for (let place = await whatHides(page); place; place = await whatHides(page)) {
        expect(place, key).toEqual({ ...place, isHidden: false });
        seen[key]++;
        await page.keyboard.press(key);
      }
    }
    // Seven days, two meals of today with the way to cook them, the plus and the button below the days.
    expect(seen).toEqual({ Tab: 13, "Shift+Tab": 13 });
  });
}
