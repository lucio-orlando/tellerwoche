import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill, formatDate } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { everywhere, type Visit } from "./everywhere";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed } from "./swiss-week";
import { isInside, lookThrough, VIEWS } from "./views";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 300_000 });

const monday = addDays(mondayOf(todayInZurich()), 7);
const sheet = (page: Page) => page.getByRole("dialog");
const heading = ({ page, t }: Pick<Visit, "page" | "t">) => sheet(page).getByRole("heading", { name: t.suggestions.title });

/** Three suggestions with every kind of reason and of gap. */
test.beforeEach(async () => {
  const { ctx, anna, beat, mia } = await createKitchen();
  const recipes = await cookbook(ctx);
  await fillPantry(ctx);
  await fillPantry(ctx, { Zwiebel: { is: 0 }, Lauch: { is: 900 }, "Vollkorn-Kuchenteig mit Butter": { is: 270 } });
  await db`update person set goal_kcal = 700, goals_visible = true`;
  await saveMeal(ctx, { type: "recipe", date: addDays(todayInZurich(), -40), slot: "abendessen", recipeId: recipes.waehe, eaters: [anna, beat, mia], guests: 0, servingsToCook: 3 });
  // Without lunch, nobody can say how the day will end.
  const gramsByPerson = { [anna]: 100, [beat]: 100, [mia]: 100 };
  await saveMeal(ctx, { type: "food", date: monday, slot: "mittagessen", foodId: await foodNamed("Apfel"), gramsByPerson });
});

/** The usual case, also on a busy machine: the suggestions are not later than the list. */
const holdListBack = (page: Page) =>
  page.route("**/plan/auswahl*", async (route) => {
    await page.waitForResponse("**/plan/vorschlaege").catch(() => {});
    await route.continue().catch(() => {});
  });

async function openMonday({ page, t }: Pick<Visit, "page" | "t">) {
  const locale = LOCALES.find((known) => messages[known] === t)!;
  const day = formatDate(new Date(`${monday}T12:00:00Z`), locale, { weekday: "long" });
  await page.goto(`/?woche=${monday}`);
  await openDay(page, monday);
  await page.getByRole("button", { name: fill(t.week.add, { day }) }).click();
}

test("suggestions and the recipes with what is at home look right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    await holdListBack(page);
    await openMonday(visit);
    await expect(heading(visit).locator("..").getByRole("button")).toHaveCount(3);
    await expect(sheet(page).getByRole("list")).toHaveCount(2);
    await expect(heading(visit)).toBeInViewport();
    await page.waitForLoadState("networkidle");
    await check("suggestions");
    await page.unroute("**/plan/auswahl*");

    let answer = () => {};
    const isAsked = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/plan/vorschlaege", async (route) => {
      await isAsked;
      await route.continue();
    });
    await openMonday(visit);
    await expect(sheet(page).getByRole("listitem").first()).toBeVisible();
    await page.waitForTimeout(500);
    answer();
    await expect(sheet(page).getByRole("button", { name: t.suggestions.title, exact: true })).toBeInViewport();
    await page.waitForLoadState("networkidle");
    await check("suggestions-late");

    await page.goto("/rezepte?da=1");
    await expect(page.getByText(t.recipes.atHomeHint)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await check("recipes-at-home");
    await page.getByText(t.recipes.leftOut.split("{")[0]!).scrollIntoViewIfNeeded();
    await check("recipes-left-out");
  });
});

test("the recipes without anything at home look right", async ({ browser }) => {
  await db`truncate stock_change cascade`;
  await everywhere(browser, async (visit) => {
    await signIn(visit);
    await expect(visit.page).toHaveURL("/");
    await visit.page.goto("/rezepte?da=1");
    await expect(visit.page.getByRole("heading", { name: visit.t.recipes.nothingAtHomeTitle })).toBeVisible();
    await visit.check("recipes-nothing-at-home");
  });
});

test.describe("on small screens and with large text", () => {
  // The language with the longest reasons.
  test.use({ locale: "es" });
  const t = messages.es;

  for (const view of VIEWS) {
    test(`suggestions and the filter fit on ${view.name}`, async ({ page }) => {
      const save = async (name: string) => {
        if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/${name}-es-${view.width}px-${view.text}.png` });
      };
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      await lookThrough(page, view);
      await holdListBack(page);
      await openMonday({ page, t });
      await expect(heading({ page, t }).locator("..").getByRole("button")).toHaveCount(3);
      await isInside(page, "[role=dialog]");
      await heading({ page, t }).scrollIntoViewIfNeeded();
      await save("suggestions");
      await page.goto("/rezepte?da=1");
      await expect(page.getByText(t.recipes.atHomeHint)).toBeAttached();
      await isInside(page, "body");
      await page.getByText(t.recipes.atHomeHint).scrollIntoViewIfNeeded();
      await save("recipes-at-home");
    });
  }
});
