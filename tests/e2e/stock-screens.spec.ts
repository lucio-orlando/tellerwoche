import { expect, type Page, test } from "@playwright/test";
import { todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { saveMeal } from "@/server/plan";
import { recordChange, setTracking } from "@/server/stock";
import { mark } from "../integration/plan-helpers";
import { everywhere } from "./everywhere";
import { foodIn } from "./foods";
import { signIn } from "./household";
import { fillPantry, markRegulars } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed } from "./swiss-week";

test.describe.configure({ timeout: 300_000 });

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
});

const sheet = (page: Page) => page.getByRole("dialog");
const openRow = (page: Page, name: string) =>
  page.locator("main li").filter({ has: page.getByText(name, { exact: true }) }).getByRole("button").first().click();

test("the stock and everything about a food look right", async ({ browser }) => {
  await fillPantry(kitchen.ctx);
  await markRegulars(kitchen.ctx);
  await recordChange(kitchen.ctx, { reason: "bought", foodId: await foodNamed("Teigwaren"), grams: 500 });
  const recipes = await cookbook(kitchen.ctx);
  const dish = { type: "recipe", date: todayInZurich(), slot: "abendessen", eaters: [kitchen.anna], guests: 0 } as const;
  for (const [recipe, servingsToCook] of [["magronen", 4], ["dal", 8]] as const) {
    await mark(kitchen.ctx, await saveMeal(kitchen.ctx, { ...dish, eaters: [kitchen.anna], recipeId: recipes[recipe], servingsToCook }), "cooked");
  }
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    await page.goto("/vorrat");
    await expect(page.getByRole("heading", { level: 1, name: t.stock.title })).toBeVisible();
    await check("stock");
    for (const fold of await page.locator("summary").all()) await fold.click();
    await page.locator("summary").first().scrollIntoViewIfNeeded();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await check("stock-end");
    await page.evaluate(() => scrollTo(0, 0));

    await openRow(page, foodIn(t, "Teigwaren"));
    await expect(sheet(page).getByText(t.stock.undoText)).toBeAttached();
    await check("stock-amount");
    await sheet(page).getByText(t.stock.noUndo.cooked).evaluate((text) => text.scrollIntoView({ block: "end" }));
    await check("stock-changes");
    await sheet(page).getByRole("button", { name: t.stock.trackings.simple }).click();
    await check("stock-switch");
    await page.getByRole("alertdialog").getByRole("button", { name: t.actions.cancel }).click();
    await page.keyboard.press("Escape");
    await openRow(page, foodIn(t, "Milch"));
    await expect(sheet(page).getByText(t.stock.undoText)).toBeAttached();
    await check("stock-simple");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);

    await page.getByRole("searchbox").fill(foodIn(t, "Milch").toLowerCase());
    await expect(page.getByRole("heading", { name: t.stock.addable })).toBeVisible();
    await check("stock-search");
    await page.getByRole("searchbox").fill("Omas Granola");
    await expect(page.getByText(fill(t.stock.nothingFound, { search: "Omas Granola" }))).toBeVisible();
    await check("stock-nothing");
  });
});

test("the stock looks right when something is wrong, late, or was switched", async ({ browser }) => {
  await fillPantry(kitchen.ctx);
  const pasta = await foodNamed("Teigwaren");
  await setTracking(kitchen.ctx, pasta, "simple");
  await setTracking(kitchen.ctx, pasta, "amount");
  await recordChange(kitchen.ctx, { reason: "check", foodId: pasta, grams: 750 });
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    await page.goto("/vorrat");
    await openRow(page, foodIn(t, "Teigwaren"));
    await sheet(page).getByText(t.stock.noUndo.switched).evaluate((text) => text.scrollIntoView({ block: "end" }));
    await check("stock-switched");
    await sheet(page).getByLabel(t.stock.amount).fill("99999999");
    await sheet(page).getByRole("button", { name: t.actions.save }).click();
    await expect(sheet(page).getByText(t.stock.amountTooMuch)).toBeVisible();
    await check("stock-wrong-amount");
    await page.keyboard.press("Escape");
    await check("stock-discard");
    await page.getByRole("alertdialog").getByRole("button", { name: t.stock.discard }).click();
    await expect(sheet(page)).toHaveCount(0);

    await page.route(/\/vorrat\/[0-9a-f-]{36}$/, (route) => route.abort());
    const [milk, banana] = [foodIn(t, "Milch"), foodIn(t, "Banane")];
    for (const name of [milk, banana]) {
      await page.locator("main li").filter({ has: page.getByText(name, { exact: true }) }).getByRole("button", { name: t.stock.states.out, exact: true }).click();
    }
    await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: milk })).toContainText(`${milk}, ${banana}`);
    await check("stock-failed");
    await page.route("**/vorrat/suche?*", () => {});
    await page.getByRole("searchbox").fill(foodIn(t, "Milch").toLowerCase());
    await expect(page.locator("main").getByText(t.loading)).toBeVisible();
    await check("stock-loading");
    await page.getByRole("searchbox").fill("");
    await openRow(page, foodIn(t, "Milch"));
    await expect(sheet(page).getByRole("alert").first()).toBeVisible();
    await check("stock-unconfirmed-sheet");
  });
});

test("an empty stock says how to begin", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    await page.goto("/vorrat");
    await expect(page.getByRole("heading", { name: t.stock.emptyTitle })).toBeVisible();
    await check("stock-empty");
  });
});

test("the shop sections look right", async ({ browser }) => {
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page).toHaveURL("/");
    await page.goto("/einstellungen/abteilungen");
    await expect(page.getByRole("heading", { level: 1, name: t.shopSections.title })).toBeVisible();
    await check("sections");
    await page.getByRole("radio", { name: t.sections.getraenke }).check();
    for (let i = 0; i < 6; i++) await page.getByRole("button", { name: t.shopSections.up }).click();
    await check("sections-moved");
    await page.getByRole("button", { name: t.shopSections.rename }).click();
    await check("sections-rename");
  });
});
