import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";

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

async function openMonday(page: Page) {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/?woche=${monday}`);
  await page.getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
}

test("what is nearly there stands above the list and says what is missing", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await openMonday(page);
  await expect(suggested(page)).toHaveText([
    /^Älplermagronen mit ApfelmusVermutlich alles da$/,
    /^Kürbissuppe mit RuchbrotVermutlich fast alles daEs fehlt: Kürbis$/,
  ]);
  // The list below is complete.
  await expect(inList(page, /Kürbissuppe/)).toBeAttached();
  // Whoever searches knows what they want.
  await sheet(page).getByRole("searchbox").fill("suppe");
  await expect(heading(page)).toHaveCount(0);
  await sheet(page).getByRole("searchbox").fill("");
  await expect(suggested(page)).toHaveCount(2);
  await suggested(page).last().click();
  await sheet(page).getByRole("button", { name: t.plan.submit }).click();
  await expect(page.getByRole("region", { name: "Montag" }).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
});

test("without stock and goals, the choice is as it was", async ({ page }) => {
  const answered = page.waitForResponse(ROUTE);
  await openMonday(page);
  expect(await (await answered).json()).toEqual([]);
  await expect(inList(page, /Kürbissuppe/)).toBeVisible();
  await expect(sheet(page).getByRole("heading", { level: 3 })).toHaveCount(0);
});

test("who eats and which meal is changed counts", async ({ page }) => {
  await fillPantry(kitchen.ctx, { Teigwaren: { is: 160 }, Kartoffel: { is: 150 }, Zwiebel: { is: 100 }, "Apfelmus, ungezuckert (Konserve)": { is: "have" } });
  const eaters = [kitchen.anna, kitchen.beat];
  await saveMeal(kitchen.ctx, { type: "recipe", date: monday, slot: "abendessen", recipeId: recipes.suppe, eaters, guests: 0, servingsToCook: 2 });
  await openMonday(page);
  await expect(inList(page, /Kürbissuppe/)).toBeVisible();
  await expect(heading(page)).toHaveCount(0);
  await sheet(page).getByRole("button", { name: t.actions.close }).click();
  await page.getByRole("region", { name: "Montag" }).getByRole("button", { name: /Kürbissuppe/ }).click();
  await sheet(page).getByRole("button", { name: t.plan.chooseAgain }).click();
  await expect(suggested(page)).toHaveText([/Älplermagronen/]);
});

test("a day that comes close to the goals is said without a word about hidden ones", async ({ page }) => {
  await db`update person set goal_kcal = 700, goals_visible = true where id = ${kitchen.anna}`;
  await db`update person set goal_kcal = 700, goals_visible = false where id = ${kitchen.beat}`;
  await db`update person set goals_visible = true where id = ${kitchen.mia}`;
  await openMonday(page);
  await expect(suggested(page).first()).toContainText("Passt zu deinem Tag");
  await expect(heading(page).locator("..")).not.toContainText("Beat");
});

for (const { what, recipesLeft, text = 100 } of [
  { what: "a long list", recipesLeft: 10 },
  { what: "a list of two", recipesLeft: 2 },
  // There, the whole sheet scrolls, and its header makes room for them.
  { what: "a list with text at 200 %", recipesLeft: 2, text: 200 },
]) {
  test(`suggestions that come late do not move ${what}`, async ({ page }) => {
    await fillPantry(kitchen.ctx);
    if (recipesLeft === 2) await db`update recipe set archived_at = now() where id not in (${recipes.magronen}, ${recipes.suppe})`;
    let answer = () => {};
    const isAsked = new Promise<void>((resolve) => (answer = resolve));
    await page.route(ROUTE, async (route) => {
      await isAsked;
      await route.continue();
    });
    await openMonday(page);
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
    const row = inList(page, /Kürbissuppe/);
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
    const hint = sheet(page).locator("[aria-hidden=true]").getByText(t.suggestions.title);
    if (text === 100) {
      await expect(heading(page)).not.toBeInViewport();
      await expect(hint).toBeInViewport();
      // What lies below it can be tapped.
      expect(await hint.evaluate((element) => getComputedStyle(element).pointerEvents)).toBe("none");
      await heading(page).scrollIntoViewIfNeeded();
    }
    await expect(heading(page)).toBeInViewport();
    await expect(hint).toHaveCount(0);
    await suggested(page).first().click();
    await expect(sheet(page).getByRole("button", { name: t.plan.submit })).toBeVisible();
  });
}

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
    await expect(rows(page).nth(1)).toContainText("Es fehlt: Kürbis");
    // Without servings, nobody can say what is needed.
    await expect(page.getByText("Omas Käseschnitten")).toHaveCount(0);
    await page.getByRole("searchbox").fill("suppe");
    await expect(rows(page)).toHaveCount(1);
    await expect(page).toHaveURL("/rezepte?da=1&suche=suppe");
    await page.getByRole("searchbox").fill("raclette");
    await expect(page.getByText(fill(t.recipes.nothingAtHomeFound, { search: "raclette" }))).toBeVisible();
    await filter(page).click();
    await expect(page).toHaveURL("/rezepte?suche=raclette");
    await expect(page.getByText(fill(t.recipes.nothingText, { search: "raclette" }))).toBeVisible();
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
