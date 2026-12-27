import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { setMealStatus } from "@/server/meal-status";
import { createDal, DAL_STEPS, lookAtIt, planDinner } from "./lentil-dal";
import { db } from "./db";
import { everywhere, type Visit } from "./everywhere";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { isInside, lookThrough } from "./views";

test.describe.configure({ timeout: 300_000 });
test.use({ locale: "de-CH" });

const today = todayInZurich();
const count = DAL_STEPS.length;
let ctx: MemberCtx;
let recipe: string;
let meal: string;
let skipped: string;
test.beforeEach(async () => {
  const kitchen = await createKitchen();
  const { anna, beat, mia } = kitchen;
  ctx = kitchen.ctx;
  await db`update person set goal_kcal = 2000, goal_protein = 90, goals_visible = true where id = ${anna}`;
  await db`update person set goal_kcal = 2700, goal_protein = 130, goals_visible = true where id = ${beat}`;
  recipe = await createDal(ctx);
  meal = await planDinner(ctx, { date: today, recipeId: recipe, eaters: [anna, beat, mia], guests: 2, servingsToCook: 6 });
  skipped = await planDinner(ctx, { date: addDays(today, 8), recipeId: recipe, eaters: [anna, beat] });
  await setMealStatus(ctx, skipped, "skipped", { version: 1, removeLeftovers: false });
});

const turn = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const isAt = async (page: Page, name: string) => {
  await expect(page.getByRole("heading", { level: 2, name })).toBeAttached();
  // Every step fades in.
  await page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)));
};
const closed = async ({ page, t }: Pick<Visit, "page" | "t">) => {
  await page.getByRole("dialog").getByRole("button", { name: t.actions.close }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
/** What leads on has to be found without looking for it. */
const isLargest = async (page: Page, name: string) => {
  const sizes = await page.locator(":is(button, a):visible").evaluateAll((all) =>
    all.map((control) => {
      const { width, height } = control.getBoundingClientRect();
      return { name: control.getAttribute("aria-label") ?? control.textContent, size: Math.round(width * height) };
    }),
  );
  const [first, second] = sizes.sort((a, b) => b.size - a.size);
  expect(first!.name, JSON.stringify(sizes)).toBe(name);
  expect(first!.size).toBeGreaterThan(1.1 * second!.size);
};

/** On its side, a phone has the buttons at its edges, and they never lie on what somebody reads. */
const areBeside = async (page: Page) => {
  const { x, width } = (await page.getByRole("main").boundingBox())!;
  const faces = await page.getByRole("navigation").locator(":is(button, a):visible > span").evaluateAll((all) =>
    all.map((face) => {
      const { left, right } = face.getBoundingClientRect();
      return { left, right };
    }),
  );
  expect(faces.filter(({ left, right }) => right > x + 1 && left < x + width - 1)).toEqual([]);
};

test("cooking looks right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    // The visit before has cooked it.
    const [seen] = await db`select version from planned_meal where id = ${meal}`;
    await setMealStatus(ctx, meal, "planned", { version: seen!.version, removeLeftovers: false });
    await signIn(visit);
    const link = page.getByRole("link", { name: fill(t.cooking.of, { title: "Rote-Linsen-Dal mit Spinat" }) });
    await expect(link).toBeVisible();
    await page.waitForLoadState("networkidle");
    await check("cook-week");
    await page.getByRole("button", { name: /Rote-Linsen-Dal/ }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: t.cooking.title })).toBeVisible();
    await check("cook-sheet");
    await closed(visit);
    await link.click();
    await isAt(page, t.recipe.ingredients);
    await page.getByRole("checkbox").nth(1).check();
    await check("cook-ingredients");
    for (const number of [1, 2, 3, 4]) {
      await turn(page, t.cooking.next);
      await isAt(page, fill(t.cooking.step, { number, count }));
      await isLargest(page, t.cooking.next);
      if (number !== 2) await check(`cook-step-${number}`);
    }
    await page.getByRole("button", { name: t.cooking.steps }).click();
    await isAt(page, t.cooking.steps);
    await check("cook-list");
    await page.getByRole("dialog").getByRole("button", { name: t.cooking.dishUp }).click();
    await isAt(page, t.cooking.dishUp);
    await check("cook-end-servings");
    await page.getByLabel(t.cooking.weight).fill("2350");
    await page.getByLabel(t.cooking.pot).fill("3000");
    await check("cook-end-wrong");
    await page.getByLabel(t.cooking.pot).fill("850");
    await check("cook-end-grams");
    await lookAtIt(page);
    await turn(page, t.week.cooked);
    await expect(page.getByRole("link", { name: t.cooking.done })).toBeVisible();
    await check("cook-end-cooked");
    // Meanwhile, somebody has put another one off, and then left it out.
    await page.goto(`/plan/${skipped}/kochen?schritt=anrichten`);
    await isAt(page, t.cooking.dishUp);
    await expect(page.getByRole("button", { name: t.cooking.markAnyway })).toBeVisible();
    await check("cook-end-other-day");
    await page.goto(`/rezepte/${recipe}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check("cook-recipe-page");
    await page.goto(`/rezepte/${recipe}/kochen?portionen=3`);
    await isAt(page, t.recipe.ingredients);
    await check("cook-recipe-ingredients");
    await page.goto(`/rezepte/${recipe}/kochen?schritt=anrichten`);
    await page.getByLabel(t.cooking.weight).fill("1500");
    await check("cook-recipe-end");
  });
});

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
for (const colorScheme of ["light", "dark"] as const) {
  test(`everything can be read in the colour of every day, in the ${colorScheme}`, async ({ page }) => {
    const t = messages["de-CH"];
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    const eaters = (await db`select id from person order by name`).map(({ id }) => id as string);
    for (const [index, weekday] of WEEKDAYS.entries()) {
      const id = await planDinner(ctx, { date: addDays(mondayOf(today), 7 + index), recipeId: recipe, eaters, guests: 1, servingsToCook: 6 });
      for (const [state, query] of Object.entries({ ingredients: "", hint: "?schritt=3", end: "?schritt=anrichten" })) {
        await page.goto(`/plan/${id}/kochen${query}`);
        await isAt(page, state === "ingredients" ? t.recipe.ingredients : state === "end" ? t.cooking.dishUp : fill(t.cooking.step, { number: 3, count }));
        if (state === "ingredients") await page.getByRole("checkbox").first().check();
        if (state === "end") {
          await page.getByLabel(t.cooking.weight).fill("2350");
          await page.getByLabel(t.cooking.pot).fill("3000");
        }
        const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
        expect(violations.flatMap(({ nodes }) => nodes.map(({ html }) => html)), `${weekday}, ${state}`).toEqual([]);
        if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/day-${index}-${weekday}-${state}-${colorScheme}.png` });
      }
    }
  });
}

/** `text` is how large the letters are that somebody has set, in percent. */
const VIEWS = [
  { name: "very-small-phone", width: 320, height: 568, text: 100 },
  { name: "very-small-phone-large-text", width: 320, height: 568, text: 200 },
  { name: "phone-large-text", width: 390, height: 844, text: 200 },
  { name: "phone-zoomed", width: 195, height: 422, text: 100 },
  { name: "phone-on-its-side", width: 844, height: 390, text: 100 },
  { name: "small-phone-on-its-side", width: 568, height: 320, text: 100 },
  { name: "phone-on-its-side-large-text", width: 844, height: 390, text: 200 },
  { name: "tablet", width: 820, height: 1180, text: 100 },
  { name: "tablet-on-its-side", width: 1180, height: 820, text: 100 },
];

for (const view of VIEWS) {
  const { name } = view;
  test(`everything of it can be read and pressed on a ${name.replaceAll("-", " ")}`, async ({ browser }) => {
    const t = messages["de-CH"];
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ locale: "de-CH", isMobile: true, hasTouch: true, colorScheme, reducedMotion: "reduce" });
      const page = await context.newPage();
      await lookThrough(page, view);
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      const check = async (state: string, scope = "body") => {
        await isInside(page, scope);
        if (scope === "body" && name.includes("phone-on-its-side")) await areBeside(page);
        if (!process.env.SCREENS) return;
        // After a jump to the end, there may be nothing to see yet.
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${process.env.SCREENS}/view-${name}-${state}-${colorScheme}.png` });
      };
      await page.goto(`/plan/${meal}/kochen`);
      await isAt(page, t.recipe.ingredients);
      await check("ingredients");
      for (const number of [1, 2, 3, 4]) {
        await turn(page, t.cooking.next);
        await isAt(page, fill(t.cooking.step, { number, count }));
        expect(await page.evaluate(() => scrollY)).toBe(0);
        await isLargest(page, t.cooking.next);
        if (number !== 2) await check(`step-${number}`);
      }
      await page.getByRole("button", { name: t.cooking.steps }).click();
      await isAt(page, t.cooking.steps);
      await check("list", "[role=dialog]");
      await closed({ page, t });
      const beside = page.getByRole("complementary");
      if (await beside.isHidden()) {
        await page.getByRole("button", { name: t.recipe.ingredients }).filter({ visible: true }).click();
        await isAt(page, t.recipe.ingredients);
        await check("sheet", "[role=dialog]");
        await closed({ page, t });
      } else {
        await expect(beside.getByRole("checkbox").first()).toBeVisible();
      }
      await turn(page, t.cooking.next);
      await isLargest(page, t.cooking.dishUp);
      await turn(page, t.cooking.dishUp);
      await isAt(page, t.cooking.dishUp);
      await page.getByLabel(t.cooking.weight).fill("2350");
      await page.getByLabel(t.cooking.pot).fill("850");
      await page.getByLabel(t.cooking.pot).blur();
      await page.evaluate(() => scrollTo(0, 0));
      await check("end");
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await check("end-below");
      await context.close();
    }
  });
}
