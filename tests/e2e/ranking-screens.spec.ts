import { expect, test } from "@playwright/test";
import { addDays, todayInZurich } from "@/domain/dates";
import { CATEGORIES } from "@/domain/strengths";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { addressOf, type Wanted } from "@/app/(app)/rezepte/address";
import { everywhere } from "./everywhere";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";

test.describe.configure({ timeout: 300_000 });

let recipes: Record<RecipeName, string>;
test.beforeEach(async () => {
  const kitchen = await createKitchen();
  recipes = await cookbook(kitchen.ctx);
  await fillPantry(kitchen.ctx);
  await saveMeal(kitchen.ctx, {
    type: "recipe", date: addDays(todayInZurich(), 1), slot: "abendessen", recipeId: recipes.dal, eaters: [kitchen.anna], guests: 0, servingsToCook: 2,
  });
});

const listOf = (wanted: Partial<Wanted>) => addressOf({ search: "", isAtHome: false, category: null, ...wanted });

test("the ranking looks right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    for (const category of CATEGORIES) {
      await page.goto(listOf({ category }));
      await expect(page.getByText(t.ranking.meaning[category])).toBeVisible();
      await check(`ranking-${category}`);
    }
    await page.goto(listOf({ category: "protein", isAtHome: true }));
    await expect(page.getByText(t.ranking.meaning.protein)).toBeVisible();
    await check("ranking-at-home");
    await page.goto(listOf({ category: "protein", search: "käseschnitten" }));
    await expect(page.getByRole("heading", { name: t.ranking.nothingTitle })).toBeVisible();
    await check("ranking-nothing");
  });
});

test("what is in a recipe looks right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    for (const name of ["dal", "waehe", "schnitten"] as const) {
      await page.goto(`/rezepte/${recipes[name]}`);
      await expect(page.getByRole("heading", { name: t.ranking.inside })).toBeVisible();
      await check(`inside-${name}`);
    }
  });
});

for (const locale of LOCALES) {
  test(`every value is on the screen at any width, also with large letters: ${locale}`, async ({ browser }) => {
    const t = messages[locale];
    const context = await browser.newContext({ locale, viewport: { width: 320, height: 640 } });
    const page = await context.newPage();
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    for (const [width, letters] of [[320, 100], [320, 200], [280, 100], [390, 200], [600, 100], [899, 100], [900, 100], [900, 150], [1024, 100]] as const) {
      await page.setViewportSize({ width, height: 640 });
      for (const path of [listOf({ category: "protein" }), listOf({ category: "saturatedFat", isAtHome: true }), `/rezepte/${recipes.dal}`]) {
        await page.goto(path);
        const cdp = await context.newCDPSession(page);
        await cdp.send("Page.setFontSizes", { fontSizes: { standard: (16 * letters) / 100 } });
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        const beyond = await page.evaluate(() =>
          [...document.querySelectorAll("main li *")].filter((one) => {
            const { left, right, width: size } = one.getBoundingClientRect();
            return size > 1 && (left < 0 || right > document.documentElement.clientWidth + 0.5) && !one.closest("nav");
          }).map((one) => `${one.tagName} ${one.textContent}`),
        );
        expect(beyond, `${path} at ${width} with ${letters} %`).toEqual([]);
        await cdp.detach();
      }
    }
    await context.close();
  });
}
