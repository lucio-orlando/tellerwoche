import { expect, type Page, test } from "@playwright/test";
import { dateOf } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { fill, formatDate } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { startWeek, WEEK_URL } from "./pretended-week";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";
import { lookThrough } from "./views";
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
let recipes: Record<RecipeName, string>;
test.beforeAll(async () => {
  app = await startWeek({});
});
test.afterAll(() => app?.stop());

test.beforeEach(async ({ page }) => {
  const { ctx, anna, beat, mia } = await createKitchen();
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true`;
  recipes = await cookbook(ctx);
  for (const [recipe, title] of Object.entries(NAMES)) await db`update recipe set title = ${title} where id = ${recipes[recipe as RecipeName]}`;
  const cook = (day: number, recipe: RecipeName, { slot = "abendessen", eaters = [anna, beat, mia], guests = 0, servings }: { slot?: Slot; eaters?: string[]; guests?: number; servings?: number } = {}) =>
    saveMeal(ctx, { type: "recipe", date: on(day), slot, recipeId: recipes[recipe], eaters, guests, servingsToCook: servings ?? eaters.length + guests });
  // So that there is a week to take over.
  for (const day of ["05", "07", "08", "09", "10"]) await saveMeal(ctx, { type: "note", date: `2027-01-${day}`, slot: "snack", text: "Fondue bei Oma", eaters: [] });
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

test("on a phone, another meal than the main dish begins with its name as well, and its time stands below", async ({ page }) => {
  const meal = dayOf(page, on(14)).getByRole("button", { name: /Birchermüesli/ });
  await expect(meal).toHaveAccessibleName(/^Birchermüesli mit Beeren Frühstück, Anna und Mia$/);
  const [name, facts] = [meal.getByText("Birchermüesli mit Beeren", { exact: true }), meal.getByText("Frühstück, ", { exact: true }).locator("..")];
  const [above, below] = [(await name.boundingBox())!, (await facts.boundingBox())!];
  expect(above.y + above.height).toBeLessThanOrEqual(below.y + 1);
  // The time takes one line, and nothing else is added, as the week has no room for more.
  expect(below.height).toBeLessThan(26);
  expect((await meal.boundingBox())!.height).toBeLessThanOrEqual(above.height + below.height + 5);

  // In a column, the time stands above the name, as for the main dish there.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(meal).toHaveAccessibleName(/^Frühstück Birchermüesli mit Beeren Anna und Mia$/);
});

for (const locale of LOCALES) {
  test(`a column without a meal says that it can be planned, whole and on one line, in ${locale}`, async ({ page }) => {
    const { week } = messages[locale];
    await db`update "user" set locale = ${locale}`;
    await db`delete from planned_meal where date in (${on(12)}, ${on(15)}, ${on(17)})`;
    const addOf = (date: string) => dayOf(page, date).locator("[data-add]").filter({ visible: true });
    const saysSo = async (date: string) => {
      const add = addOf(date);
      await expect(add).toHaveAccessibleName(fill(week.add, { day: formatDate(dateOf(date), locale, { weekday: "long" }) }));
      const word = add.getByText(week.plan, { exact: true });
      await expect(word).toBeVisible();
      const { lines, isInside } = await word.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const [text, column] = [range.getBoundingClientRect(), element.closest("section")!.getBoundingClientRect()];
        return { lines: range.getClientRects().length, isInside: text.left >= column.left + 8 && text.right <= column.right - 8 };
      });
      expect({ lines, isInside }, date).toEqual({ lines: 1, isInside: true });
      const { width, height } = (await add.boundingBox())!;
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    };
    for (const width of [1024, 1280]) {
      await page.setViewportSize({ width, height: 768 });
      await page.goto("/");
      for (const date of [15, 17].map(on)) await saysSo(date);
      // Beside meals, the plus is enough, and what is over has nothing to plan.
      for (const date of [12, 14, 16].map(on)) {
        await expect(addOf(date)).toBeVisible();
        await expect(dayOf(page, date).getByText(week.plan, { exact: true })).toHaveCount(0);
      }
      await page.goto("/?woche=2027-01-18");
      for (const day of [18, 19, 20, 21, 22, 23, 24]) await saysSo(on(day));
    }
    // All of it is one button.
    await addOf(on(20)).getByText(week.plan, { exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

/** What can be seen of what has the focus, and of what it is a part of. Null once the focus has left the days. */
const sight = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement as HTMLElement;
    if (!focused.closest("[data-week]") || focused.closest("[data-week] > header")) return null;
    // The button of a band is as large as the band, and so is its ring.
    const box = (getComputedStyle(focused, "::after").position === "absolute" ? focused.offsetParent! : focused).getBoundingClientRect();
    const bars = [...document.querySelectorAll("header, header [role=status] > *")]
      .filter((bar) => /sticky|fixed/.test(getComputedStyle(bar.closest("header")!).position))
      .map((bar) => bar.getBoundingClientRect());
    const isAbove = ({ top }: DOMRect) => top < innerHeight / 4;
    const top = Math.max(0, ...bars.filter(isAbove).map(({ bottom }) => bottom));
    const bottom = Math.min(innerHeight, ...bars.filter((bar) => !isAbove(bar)).map(({ top }) => top));
    const seen = Math.min(box.bottom, bottom) - Math.max(box.top, top);
    return { name: focused.textContent, height: box.height, seen, place: [box.top, box.bottom, top, bottom].map(Math.round).join(" ") };
  });

/** With the keyboard, there and back. Of each control, all can be seen, or at least `enough` pixels. Returns how many there were each way. */
async function goThrough(page: Page, enough = Infinity) {
  const found = { Tab: 0, "Shift+Tab": 0 };
  const hidden: string[] = [];
  await page.locator("[data-week] > header a").filter({ visible: true }).last().focus();
  for (const key of ["Tab", "Shift+Tab"] as const) {
    await page.keyboard.press(key);
    for (let control = await sight(page); control; control = await sight(page)) {
      if (control.seen < Math.min(control.height, enough) - 0.5) hidden.push(`${key} ${control.name}: ${control.place}`);
      found[key]++;
      await page.keyboard.press(key);
    }
  }
  expect(hidden).toEqual([]);
  return found;
}

for (const [width, height] of [[390, 844], [390, 560], [640, 400], [960, 600]] as const) {
  test(`whatever has the focus of the keyboard is in sight on ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // Seven days, two meals of today with the way to cook them, the plus and the button below the days.
    expect(await goThrough(page)).toEqual({ Tab: 13, "Shift+Tab": 13 });
  });
}

for (const { enough, ...view } of [
  { name: "a phone", width: 390, height: 844, text: 100 },
  { name: "a very small phone", width: 320, height: 568, text: 100 },
  // Some of the bands are higher than the room that is left.
  { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200, enough: 44 },
]) {
  test(`whatever has the focus of the keyboard is in sight above a note on ${view.name}`, async ({ page }) => {
    await lookThrough(page, view);
    await page.goto("/");
    await page.getByRole("button", { name: t.takeOver.title }).click();
    await page.getByRole("dialog").getByRole("button", { name: /\d Mahlzeiten übernehmen/ }).click();
    await expect(page.getByRole("banner").getByText(/\d Mahlzeiten übernommen/)).toBeVisible();
    await expect(toggleOf(page, on(14))).toHaveAttribute("aria-expanded", "true");
    await expect(dayOf(page, on(14)).getByRole("button", { name: /Fondue bei Oma/ })).toBeVisible();
    // The browser brings the place back that the week had below the sheet.
    await page.waitForTimeout(500);
    // One more meal of today than above.
    expect(await goThrough(page, enough)).toEqual({ Tab: 14, "Shift+Tab": 14 });
  });
}

test("a day for which nobody has planned the recipe leaves the open one alone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // The first evening without a dinner.
  await db`delete from planned_meal where date = ${on(16)}`;
  await page.goto(`/?planen=${recipes.magronen}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveAccessibleName(/Älplermagronen/);
  await sheet.getByRole("button", { name: t.actions.close }).click();
  await expect(sheet).toHaveCount(0);
  await expect(toggleOf(page, on(14))).toHaveAttribute("aria-expanded", "true");
  const navigation = page.getByRole("navigation", { name: t.navigation.label });
  await navigation.getByRole("link", { name: t.navigation.shopping }).click();
  await expect(page).toHaveURL(/einkauf/);
  await navigation.getByRole("link", { name: t.navigation.week }).click();
  await expect(toggleOf(page, on(14))).toHaveAttribute("aria-expanded", "true");
});

for (const view of [
  { name: "a page of 260 pixels", width: 260, height: 600, text: 100 },
  { name: "a page of 288 pixels", width: 288, height: 600, text: 100 },
  { name: "a phone with text at 150 %", width: 390, height: 844, text: 150 },
]) {
  test(`the name of a dish does not tear beside the way to cook it on ${view.name}`, async ({ page }) => {
    await db`update recipe set title = 'Gemüselasagne' where id = ${recipes.muesli}`;
    await lookThrough(page, view);
    await page.goto("/");
    const name = dayOf(page, on(14)).getByText("Gemüselasagne", { exact: true });
    await expect(name).toBeVisible();
    const lines = await name.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return new Set([...range.getClientRects()].map(({ top }) => top)).size;
    });
    expect(lines).toBe(1);
  });
}
