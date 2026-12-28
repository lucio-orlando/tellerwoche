import { expect, type Page, test } from "@playwright/test";
import { todayInZurich } from "@/domain/dates";
import { fill, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import { messages } from "@/messages";
import { API_KEY } from "../claude-api";
import { besideApp } from "./app";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { signIn } from "./household";
import { createDal, DAL_STEPS, lookAtIt, planDinner } from "./lentil-dal";
import { createKitchen } from "./recipes";
import { preload, startServer } from "./server";
import dal from "./translated-dal.json" with { type: "json" };
import { isInside, lookThrough, VIEWS } from "./views";

test.describe.configure({ timeout: 600_000 });

/** A second app with the same database, whose AI only pretends. */
const WITH_AI = besideApp(1);
const TITLE = "Rote-Linsen-Dal mit Spinat";
let stopServer: () => Promise<unknown> = async () => {};
let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipe: string;

test.beforeAll(async () => {
  stopServer = await startServer(WITH_AI, { ANTHROPIC_API_KEY: API_KEY, NODE_OPTIONS: preload("pretend-ai.mjs") });
});
test.afterAll(() => stopServer());
test.beforeEach(async () => {
  kitchen = await createKitchen();
  recipe = await createDal(kitchen.ctx);
});

/** As if the AI had done its work already. */
async function translateDal() {
  await db`update household set recipe_languages = '{es,en}'`;
  for (const [language, texts] of Object.entries(dal)) {
    await db`
      insert into recipe_translation (household_id, recipe_id, language, texts)
      values (${kitchen.ctx.householdId}, ${recipe}, ${language}, ${db.json(texts)})
      on conflict (recipe_id, language) do nothing`;
  }
}
const titleIn = (locale: Locale) => (locale === "de-CH" ? TITLE : dal[locale][TITLE]);
const stepsIn = (locale: Locale) => (locale === "de-CH" ? DAL_STEPS : DAL_STEPS.map((step) => dal[locale][step as keyof typeof dal.es]));
const localeOf = async (page: Page) => (await page.locator("html").getAttribute("lang")) as Locale;
const settle = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)));

test.describe("in Spanish", () => {
  test.use({ locale: "es-ES", baseURL: WITH_AI });
  const t = messages.es;
  const words = t.ai.translate;

  test("an administrator chooses a language, sees the cost and has all recipes translated", async ({ page }) => {
    for (const title of ["Linsensuppe", "Linseneintopf", "Linsensalat"]) await createDal(kitchen.ctx, { title });
    await signIn({ page, t });
    await expect(page).toHaveURL(`${WITH_AI}/`);
    await page.goto("/rezepte");
    await expect(page.getByRole("link", { name: TITLE })).toBeVisible();

    await page.goto("/einstellungen/ki");
    const start = page.getByRole("button", { name: plural(words.start, 4, "es") });
    await expect(page.getByRole("switch", { name: "Español" })).not.toBeChecked();
    await expect(start).toHaveCount(0);
    await page.getByRole("switch", { name: "Español" }).click();
    await expect(page.getByRole("switch", { name: "Español" })).toBeChecked();
    await expect(page.getByText(plural(words.missing, 4, "es"))).toContainText("0,01");
    await start.click();
    // Three at a time, so the fourth is still on its way when the page looks again.
    await expect(page.getByText(fill(words.running, { done: "3", total: "4" }))).toBeFocused();
    // Whoever cannot see the page hears how it ended as well.
    await expect(page.getByRole("status").filter({ hasText: words.complete })).toHaveCount(1);
    await expect(page.locator("p:not([role])", { hasText: words.complete })).toBeFocused();
    await page.reload();
    await expect(page.getByRole("switch", { name: "Español" })).toBeChecked();
    await expect(page.getByText(words.complete)).toBeVisible();
    // A new language has everything still to come.
    await page.getByRole("switch", { name: "English" }).click();
    await expect(page.getByRole("button", { name: plural(words.start, 4, "es") })).toBeVisible();

    await page.goto("/rezepte?suche=lentejas");
    await expect(page.getByRole("link", { name: titleIn("es") })).toBeVisible();
    await expect(page.getByRole("link", { name: "Linsensuppe" })).toHaveCount(0);
  });

  test("once the budget of the month is used up, nothing is asked and the page says so", async ({ page }) => {
    await db`insert into ai_usage (month, micro_usd) values (to_char(now() at time zone 'Europe/Zurich', 'YYYY-MM'), 1999999)`;
    await db`update household set recipe_languages = '{es}'`;
    await signIn({ page, t });
    await expect(page).toHaveURL(`${WITH_AI}/`);
    await page.goto("/einstellungen/ki");
    await expect(page.getByText(plural(words.missing, 1, "es"))).toContainText(words.tooMuch);
    await page.getByRole("button", { name: plural(words.start, 1, "es") }).click();
    await expect(page.getByText(words.month.split("{date}")[0]!)).toBeVisible();
    await expect(page.getByRole("button", { name: plural(words.start, 1, "es") })).toBeEnabled();
  });

  test("a recipe that somebody writes is translated without being asked", async ({ page }) => {
    await db`update household set recipe_languages = '{es}'`;
    await signIn({ page, t });
    await expect(page).toHaveURL(`${WITH_AI}/`);
    await page.goto("/rezepte/neu/selbst");
    await page.getByLabel(t.recipeForm.title).fill("Linsensuppe mit Speck");
    await page.getByLabel(t.recipeForm.ingredients).fill("320 g rote Linsen");
    await page.getByLabel(t.recipeForm.steps).fill(DAL_STEPS.join("\n"));
    await page.getByRole("button", { name: t.recipeForm.submit }).click();
    await page.waitForURL(/pruefen/);
    await expect(async () => {
      await page.goto("/rezepte");
      await expect(page.getByRole("link", { name: "Linsensuppe mit Speck (es)" })).toBeVisible({ timeout: 500 });
    }).toPass();
  });

  test("the original of a recipe is one tap away, and is what somebody edits", async ({ page }) => {
    await translateDal();
    await signIn({ page, t });
    await expect(page).toHaveURL(`${WITH_AI}/`);
    await page.goto(`/rezepte/${recipe}`);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText(titleIn("es"));
    await expect(page.locator("[lang=de]")).toHaveCount(0);
    await page.getByRole("link", { name: t.recipe.showOriginal }).click();
    await expect(heading).toHaveText(TITLE);
    await expect(heading).toHaveAttribute("lang", "de");
    await expect(page.getByText(DAL_STEPS[0]!)).toHaveAttribute("lang", "de");
    await expect(page.getByText(t.recipe.isOriginal)).toBeVisible();
    await page.getByRole("link", { name: t.recipe.showTranslation }).click();
    await expect(heading).toHaveText(titleIn("es"));
    await page.getByRole("link", { name: t.actions.edit }).click();
    await expect(page.getByLabel(t.recipeForm.title)).toHaveValue(TITLE);
    await expect(page.getByText(t.recipe.editsOriginal)).toBeVisible();
  });

  test("whoever cooks changes to the original and back at the same step, with what is ticked", async ({ page }) => {
    await translateDal();
    await signIn({ page, t });
    await expect(page).toHaveURL(`${WITH_AI}/`);
    await page.goto(`/rezepte/${recipe}/kochen`);
    const original = page.getByRole("button", { name: t.recipe.showOriginal });
    await page.getByRole("checkbox").first().check();
    await original.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(TITLE);
    await expect(page.getByRole("checkbox").first()).toBeChecked();
    await original.click();
    await page.getByRole("button", { name: t.cooking.next, exact: true }).click();
    await expect(page.getByText(stepsIn("es")[0]!)).toBeVisible();
    await lookAtIt(page);
    await original.click();
    await expect(original).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(DAL_STEPS[0]!)).toBeVisible();
    await expect(page.getByText(stepsIn("es")[0]!)).toHaveCount(0);
  });

  test("the way to the original fits onto every screen", async ({ browser }) => {
    await translateDal();
    for (const view of VIEWS) {
      const context = await browser.newContext({ locale: "es-ES", baseURL: WITH_AI, reducedMotion: "reduce" });
      const page = await context.newPage();
      await signIn({ page, t });
      await expect(page).toHaveURL(`${WITH_AI}/`);
      await lookThrough(page, view);
      for (const path of [`/rezepte/${recipe}`, `/rezepte/${recipe}/kochen`, `/rezepte/${recipe}/kochen?schritt=4`, "/einstellungen/ki"]) {
        await page.goto(path);
        await test.step(`${path} on ${view.name}`, () => isInside(page, "body"));
      }
      await context.close();
    }
  });
});

test("the languages, a translated recipe and its steps look right", async ({ browser }) => {
  await planDinner(kitchen.ctx, { date: todayInZurich(), recipeId: recipe, eaters: [kitchen.anna, kitchen.beat] });
  await everywhere(browser, async ({ page, t, check }) => {
    await db`truncate recipe_translation`;
    await db`update household set recipe_languages = '{}'`;
    await signIn({ page, t });
    await expect(page).toHaveURL(`${WITH_AI}/`);
    const language = await localeOf(page);
    await page.goto("/einstellungen/ki");
    await expect(page.getByRole("heading", { name: t.ai.translate.title })).toBeVisible();
    await check("languages-none");
    await db`update household set recipe_languages = '{es,en}'`;
    await page.reload();
    await expect(page.getByRole("button", { name: plural(t.ai.translate.start, 1, language) })).toBeVisible();
    await check("languages");

    await translateDal();
    await page.goto("/");
    await expect(page.getByText(titleIn(language)).first()).toBeAttached();
    await page.goto(`/rezepte/${recipe}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titleIn(language));
    await check("recipe-translated");
    await page.goto(`/rezepte/${recipe}/kochen`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titleIn(language));
    await check("cooking-translated");
    await page.getByRole("button", { name: t.cooking.next, exact: true }).click();
    await expect(page.getByText(stepsIn(language)[0]!)).toBeVisible();
    await settle(page);
    await check("cooking-translated-step");
    // Who reads the recipe as it was written needs no way to it.
    const original = page.getByRole("button", { name: t.recipe.showOriginal });
    await expect(original).toHaveCount(language === "de-CH" ? 0 : 1);
    if (language === "de-CH") return;
    await original.click();
    await settle(page);
    await check("cooking-original-step");
  }, WITH_AI);
});
