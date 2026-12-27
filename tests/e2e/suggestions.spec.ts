import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { chooseInMenu } from "./meal-page";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed, type RecipeName } from "./swiss-week";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** Next week, so that every day of it lies ahead whenever the tests run. */
const monday = addDays(mondayOf(todayInZurich()), 7);
const ROUTE = "**/plan/vorschlaege";

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
  recipes = await cookbook(kitchen.ctx);
});

const sheet = (page: Page) => page.getByRole("dialog");
const heading = (page: Page) => sheet(page).getByRole("heading", { name: t.suggestions.title });
/** The three groups of rows are lists of their own. */
const suggested = (page: Page) => heading(page).locator("..").getByRole("button");
const inList = (page: Page, name: RegExp) => sheet(page).getByRole("list").last().getByRole("button", { name });

/** Two recipes stand out: one with everything, and one with all but the eggs that nobody can weigh. */
async function fillWithLeek() {
  await fillPantry(kitchen.ctx);
  await fillPantry(kitchen.ctx, { Lauch: { is: 900 }, "Vollkorn-Kuchenteig mit Butter": { is: 270 } });
}

/** Holds back the suggestions until `answer` is called. */
async function holdBack(page: Page) {
  let answer = () => {};
  const isAsked = new Promise<void>((resolve) => (answer = resolve));
  await page.unroute(ROUTE);
  await page.route(ROUTE, async (route) => {
    await isAsked;
    await route.continue().catch(() => {});
  });
  return () => answer();
}

async function openMonday(page: Page) {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/?woche=${monday}`);
  await openDay(page, monday);
  await page.getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
}

test("what is nearly there stands above the list and says what is missing", async ({ page }) => {
  await fillWithLeek();
  await openMonday(page);
  await expect(suggested(page)).toHaveText([
    /^Älplermagronen mit ApfelmusVermutlich alles da$/,
    /^Lauchwähe mit GreyerzerVermutlich fast alles da1 Zutat ohne Angabe$/,
  ]);
  // The list below is complete.
  await expect(inList(page, /Lauchwähe/)).toBeAttached();
  // Whoever searches knows what they want.
  await sheet(page).getByRole("searchbox").fill("wähe");
  await expect(heading(page)).toHaveCount(0);
  await sheet(page).getByRole("searchbox").fill("");
  await expect(suggested(page)).toHaveCount(2);
  await suggested(page).last().click();
  await sheet(page).getByRole("button", { name: t.plan.submit }).click();
  await expect(page.getByRole("region", { name: "Montag" }).getByRole("button", { name: /Lauchwähe/ })).toBeVisible();
});

test("without stock and goals, the choice is as it was", async ({ page }) => {
  const answered = page.waitForResponse(ROUTE);
  await openMonday(page);
  expect(await (await answered).json()).toEqual([]);
  await expect(inList(page, /Kürbissuppe/)).toBeVisible();
  await expect(sheet(page).getByRole("heading", { level: 3 })).toHaveCount(0);
});

test("who eats and which meal is changed counts", async ({ page }) => {
  await fillPantry(kitchen.ctx, { Teigwaren: { is: 160 }, Kartoffel: { is: 150 }, Zwiebel: { is: 100 }, "Apfelmus, ungezuckert": { is: "have" } });
  const eaters = [kitchen.anna, kitchen.beat];
  await saveMeal(kitchen.ctx, { type: "recipe", date: monday, slot: "abendessen", recipeId: recipes.suppe, eaters, guests: 0, servingsToCook: 2 });
  await openMonday(page);
  await expect(inList(page, /Kürbissuppe/)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await sheet(page).getByRole("button", { name: t.actions.close }).click();
  await page.getByRole("region", { name: "Montag" }).getByRole("button", { name: /Kürbissuppe/ }).click();
  await chooseInMenu(page, t, t.plan.chooseAgain);
  await expect(suggested(page)).toHaveText([/Älplermagronen/]);
});

test("a day that comes close to the goals is said, unless somebody at the table hides theirs", async ({ page }) => {
  const { ctx, anna, beat, mia } = kitchen;
  await db`update person set goal_kcal = 760, goals_visible = true`;
  const apple = await foodNamed("Apfel");
  await saveMeal(ctx, { type: "food", date: monday, slot: "mittagessen", foodId: apple, gramsByPerson: { [anna]: 100, [beat]: 100, [mia]: 100 } });
  await openMonday(page);
  await expect(suggested(page).first()).toContainText("Passt zum Tag");
  await db`update person set goals_visible = false where id = ${beat}`;
  const answered = page.waitForResponse(ROUTE);
  await openMonday(page);
  expect(await (await answered).json()).toEqual([]);
  await expect(inList(page, /Kürbissuppe/)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
});

for (const { what, recipesLeft, width = 390, text = 100 } of [
  { what: "a long list", recipesLeft: 10 },
  { what: "a list of two", recipesLeft: 2 },
  { what: "a list on a very small phone", recipesLeft: 10, width: 320 },
  // There, the whole sheet scrolls, and its header makes room for them.
  { what: "a list with text at 200 %", recipesLeft: 2, text: 200 },
]) {
  test(`suggestions that come late do not move ${what}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await fillWithLeek();
    if (recipesLeft === 2) await db`update recipe set archived_at = now() where id not in (${recipes.magronen}, ${recipes.waehe})`;
    const answer = await holdBack(page);
    await openMonday(page);
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
    const row = inList(page, /Lauchwähe/);
    await row.scrollIntoViewIfNeeded();
    await expect(row).toBeInViewport();
    // Longer than it takes to look at the list.
    await page.waitForTimeout(600);
    const before = await row.boundingBox();
    const answered = page.waitForResponse(ROUTE);
    answer();
    await answered;
    await expect(suggested(page)).toHaveCount(2);
    expect((await row.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    if (text === 100) {
      await expect(heading(page)).not.toBeInViewport();
      const mark = sheet(page).getByRole("button", { name: t.suggestions.title, exact: true });
      // It has a place of its own above the rows, and is large enough for a finger.
      const [place, body] = [(await mark.boundingBox())!, (await sheet(page).getByRole("list").first().locator("xpath=ancestor::*[contains(@class,'overflow-y-auto')][1]").boundingBox())!];
      expect(place.y + place.height).toBeLessThanOrEqual(body.y);
      expect(Math.min(place.width, place.height)).toBeGreaterThanOrEqual(44);
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/suggestions-late-de-CH-${width}px-${recipesLeft}-recipes.png` });
      await mark.click();
      await expect(mark).toHaveCount(0);
      await expect(heading(page)).toBeFocused();
    }
    await expect(heading(page)).toBeInViewport();
    await suggested(page).first().click();
    await expect(sheet(page).getByRole("button", { name: t.plan.submit })).toBeVisible();
  });
}

test("what was good for another meal is gone at once, and the rows stay where they are when the answer comes", async ({ page }) => {
  await fillWithLeek();
  await openMonday(page);
  await expect(suggested(page)).toHaveCount(2);
  const answer = await holdBack(page);
  const [breakfast, row] = [sheet(page).getByRole("radio", { name: t.slots.fruehstueck }), inList(page, /Kürbissuppe/)];
  // Read in the very same moment, not after a while.
  const isGoneAtOnce = await breakfast.evaluate((radio, title) => {
    (radio as HTMLInputElement).click();
    return ![...document.querySelectorAll("[role=dialog] h3")].some(({ textContent }) => textContent === title);
  }, t.suggestions.title);
  expect(isGoneAtOnce).toBe(true);
  await expect(breakfast).toBeChecked();
  await page.waitForTimeout(600);
  const before = await row.boundingBox();
  answer();
  await expect(suggested(page)).toHaveCount(2);
  expect((await row.boundingBox())!.y).toBeCloseTo(before!.y, 0);
});

for (const { what, width, height, text = 100 } of [
  { what: "a phone on its side", width: 844, height: 390 },
  { what: "a small phone on its side", width: 667, height: 375 },
  { what: "a phone with text at 200 %", width: 390, height: 844, text: 200 },
]) {
  test(`after a change of meal, a late answer leaves the tiles where they are on ${what}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await fillWithLeek();
    await openMonday(page);
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
    await expect(suggested(page)).toHaveCount(2);
    const answer = await holdBack(page);
    const tile = sheet(page).getByRole("radio", { name: t.slots.fruehstueck }).locator("..");
    await tile.click();
    await expect(heading(page)).toHaveCount(0);
    await page.waitForTimeout(600);
    const before = await tile.boundingBox();
    answer();
    await expect(suggested(page)).toHaveCount(2);
    expect((await tile.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    await expect(tile).toBeInViewport();
  });
}

test("whoever has gone on to the rows after a change of meal keeps them in place on a phone on its side", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fillWithLeek();
  await openMonday(page);
  await expect(suggested(page)).toHaveCount(2);
  const answer = await holdBack(page);
  await sheet(page).getByRole("radio", { name: t.slots.fruehstueck }).locator("..").click();
  await expect(heading(page)).toHaveCount(0);
  await page.mouse.move(400, 250);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(600);
  const row = inList(page, /Kürbissuppe/);
  const before = await row.boundingBox();
  answer();
  await expect(suggested(page)).toHaveCount(2);
  expect((await row.boundingBox())!.y).toBeCloseTo(before!.y, 0);
});

test("the list does without suggestions if they cannot be loaded", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await page.route(ROUTE, (route) => route.abort());
  await openMonday(page);
  await expect(inList(page, /Kürbissuppe/)).toBeVisible();
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  await inList(page, /Kürbissuppe/).click();
  await expect(sheet(page).getByRole("button", { name: t.plan.submit })).toBeVisible();
});

test.describe("the recipes with what is at home", () => {
  const filter = (page: Page) => page.getByRole("link", { name: t.recipes.atHome });
  const rows = (page: Page) => page.getByRole("main").getByRole("listitem");

  test("stand in the order of what is missing, also while searching", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/rezepte");
    await expect(rows(page)).toHaveCount(10);
    await filter(page).click();
    await expect(page).toHaveURL("/rezepte?da=1");
    await expect(filter(page)).toHaveAttribute("aria-current", "true");
    await expect(rows(page).first()).toContainText("Vermutlich alles da");
    // Less is missing for the soup than for the vegetables, but it is the pumpkin.
    const texts = await rows(page).allTextContents();
    const placeOf = (text: string) => texts.findIndex((row) => row.includes(text));
    expect(placeOf("Es fehlen: Zucchetti und Peperoni")).toBeGreaterThan(0);
    expect(placeOf("Es fehlt: Kürbis")).toBeGreaterThan(placeOf("Es fehlen: Zucchetti und Peperoni"));
    // Without servings, nobody can say what is needed.
    await expect(page.getByText("Omas Käseschnitten")).toHaveCount(0);
    await expect(page.getByText(/^Nicht dabei: 1 Rezept ohne Portionen/)).toBeVisible();
    await page.getByRole("searchbox").fill("suppe");
    await expect(rows(page)).toHaveCount(1);
    await expect(page).toHaveURL("/rezepte?da=1&suche=suppe");
    await page.getByRole("searchbox").fill("raclette");
    await expect(page.getByText(fill(t.recipes.nothingAtHomeFound, { search: "raclette" }))).toBeVisible();
    await filter(page).click();
    await expect(page).toHaveURL("/rezepte?suche=raclette");
    await expect(page.getByText(fill(t.recipes.nothingText, { search: "raclette" }))).toBeVisible();
  });

  test("stay chosen if somebody types and taps on a slow connection, in either order", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/rezepte");
    await page.route(/\/rezepte\?.*_rsc/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue().catch(() => {});
    });
    await page.getByRole("searchbox").fill("suppe");
    await filter(page).click();
    await expect(page).toHaveURL("/rezepte?da=1&suche=suppe");
    // Nothing that was still waiting changes it afterwards.
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL("/rezepte?da=1&suche=suppe");
    await expect(rows(page)).toHaveCount(1);
    await filter(page).click();
    await page.getByRole("searchbox").fill("curry");
    await expect(page).toHaveURL("/rezepte?suche=curry");
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL("/rezepte?suche=curry");
    await expect(filter(page)).not.toHaveAttribute("aria-current");
  });

  test("belong to the text in the field, also after going back", async ({ page }) => {
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await fillPantry(kitchen.ctx);
    await page.goto("/rezepte?suche=suppe");
    await filter(page).click();
    await expect(page).toHaveURL("/rezepte?da=1&suche=suppe");
    const field = page.getByRole("searchbox");
    await field.fill("curry");
    await expect(page).toHaveURL("/rezepte?da=1&suche=curry");
    await expect(rows(page)).toHaveText([/Pouletcurry/]);
    await page.goBack();
    await expect(rows(page)).toHaveText([/Kürbissuppe/]);
    await expect(field).toHaveValue("suppe");
    // Whoever is about to type the next word keeps the space before it.
    await field.fill("mit ");
    await expect(page).toHaveURL("/rezepte?suche=mit");
    await page.waitForTimeout(500);
    await expect(field).toHaveValue("mit ");
  });

  test("do not send anybody to the stock if that would not help", async ({ page }) => {
    await db`delete from recipe_ingredient`;
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/rezepte?da=1");
    await expect(page.getByText("Nicht dabei: 1 Rezept ohne Portionen und 9 Rezepte, für die keine Zutat sicher reicht.")).toBeVisible();
    await expect(page.getByRole("link", { name: t.recipes.toStock })).toHaveCount(0);
  });

  test("say so if only servings are missing", async ({ page }) => {
    await db`update recipe set servings = null`;
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/rezepte?da=1");
    await expect(page.getByText("Nicht dabei: 10 Rezepte ohne Portionen.")).toBeVisible();
    await expect(page.getByRole("heading", { name: t.recipes.nothingAtHomeTitle })).toHaveCount(0);
  });

  test("lead to the stock if nothing is in it", async ({ page }) => {
    await fillPantry(kitchen.ctx, { Salz: { is: "have" } });
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/rezepte?da=1");
    await expect(page.getByRole("heading", { name: t.recipes.nothingAtHomeTitle })).toBeVisible();
    await page.getByRole("link", { name: t.recipes.toStock }).click();
    await expect(page).toHaveURL("/vorrat");
  });
});
