import { expect, type Page, type Route, test } from "@playwright/test";
import { plural } from "@/i18n/format";
import { messages } from "@/messages";
import { updateFoodPrefs } from "@/server/foods";
import { getStock, recordChange } from "@/server/stock";
import { member } from "./app";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { itemNamed, planShopping, startList } from "./shopping";
import { API, line, posts, saved } from "./shopping-page";
import { foodNamed } from "./swiss-week";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", actionTimeout: 10_000 });

const t = messages["de-CH"];
let kitchen: Awaited<ReturnType<typeof createKitchen>>;

/** A list for the week, and milk that is always bought again. */
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await planShopping(kitchen);
  const milk = await foodNamed("Milch");
  await updateFoodPrefs(kitchen.ctx, milk, { regular: true });
  await recordChange(kitchen.ctx, { reason: "check", foodId: milk, state: "have" });
  await startList(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

/** Less than the list waits before it asks again by itself. */
const SOON = { timeout: 3000 };
const SAID = /\/vorrat\/[0-9a-f-]{36}$/;
const go = async (page: Page, name: "shopping" | "stock") => {
  await page.getByRole("link", { name: t.navigation[name], exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: t[name].title })).toBeVisible();
};
const row = (page: Page, name: string) => page.locator("main li").filter({ has: page.getByText(name, { exact: true }) });
const state = (page: Page, food: string, name: string) => row(page, food).getByRole("button", { name, exact: true });
const stateOf = async (name: string) => (await getStock(kitchen.ctx, [await foodNamed(name)])).values().next().value!.state;
const slowly = async (route: Route) => {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await route.continue();
};

test.describe("the stock and the list", () => {
  test("what is empty is on the list, also for somebody who goes there faster than the answer comes", async ({ page }) => {
    await go(page, "stock");
    await page.route(SAID, (route) => (route.request().method() === "PUT" ? slowly(route) : route.fallback()));
    await state(page, "Milch", "Leer").click();
    await go(page, "shopping");
    await expect(line(page, "Milch")).toBeVisible(SOON);
  });

  test("what was ticked is in the stock, also for somebody who goes there faster than the answer comes", async ({ page }) => {
    await go(page, "shopping");
    await page.route(API, posts(slowly));
    await line(page, "Kürbis").click();
    await go(page, "stock");
    await expect(row(page, "Kürbis")).toBeVisible(SOON);
  });

  test("going back shows neither of them as it was before", async ({ page }) => {
    await go(page, "stock");
    await expect(row(page, "Kürbis")).toHaveCount(0);
    await go(page, "shopping");
    await expect(line(page, "Milch")).toHaveCount(0);
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "bought");
    await page.goBack();
    await expect(row(page, "Kürbis")).toBeVisible(SOON);
    await state(page, "Milch", "Leer").click();
    await expect.poll(() => stateOf("Milch")).toBe("out");
    await page.goForward();
    await expect(line(page, "Milch")).toBeVisible(SOON);
    // What was opened again there has not been bought.
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "needed");
    await page.goBack();
    await expect(row(page, "Kürbis").getByText("0 g")).toBeAttached(SOON);
    expect((await itemNamed(kitchen.ctx, "Milch")).state).toBe("needed");
  });
});

test.describe("after somebody else has signed in beside it", () => {
  const signInBeside = async (page: Page, person?: typeof member) => {
    const beside = await page.context().newPage();
    await signIn({ page: beside, t }, person);
    await expect(beside).toHaveURL("/");
    await beside.close();
  };
  const note = (page: Page) => page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" });

  test("a tap in the stock waits for whoever has made it", async ({ page }) => {
    await go(page, "stock");
    await signInBeside(page, member);
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText(t.errors.otherPerson);
    await expect(state(page, "Milch", "Da")).toHaveAttribute("aria-pressed", "true");
    expect(await stateOf("Milch")).toBe("have");
    await signInBeside(page);
    await note(page).getByRole("button", { name: t.plan.tryAgain }).click();
    await expect.poll(() => stateOf("Milch")).toBe("out");
    await expect(note(page)).toHaveCount(0);
  });

  test("the sheet saves nothing either, and the next page is that of the new person", async ({ page }) => {
    await go(page, "stock");
    await row(page, "Milch").getByRole("button").first().click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("switch")).toBeChecked();
    await signInBeside(page, member);
    await sheet.getByRole("switch").click();
    await expect(sheet.getByRole("alert")).toContainText(t.errors.otherPerson);
    await expect(sheet.getByRole("switch")).toBeChecked();
    await sheet.getByRole("button", { name: "Leer", exact: true }).click();
    await expect(sheet.getByRole("alert")).toContainText(t.errors.otherPerson);
    await page.keyboard.press("Escape");
    await note(page).getByRole("button", { name: t.actions.dismiss }).click();
    await expect(note(page)).toHaveCount(0);
    await expect(async () => {
      await state(page, "Milch", "Knapp").click();
      await expect.poll(() => stateOf("Milch"), { timeout: 1000 }).toBe("low");
    }).toPass();
  });
});

test("signing out asks once about everything that is not saved, and then drops it", async ({ page }) => {
  const question = (count: number) => page.getByRole("alertdialog", { name: plural(t.shopping.leaving.title, count, "de-CH") });
  const signOut = page.getByRole("button", { name: t.actions.signOut });
  await go(page, "stock");
  await page.route(SAID, (route) => route.abort());
  await state(page, "Milch", "Leer").click();
  await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toBeVisible();
  await go(page, "shopping");
  await page.route(API, (route) => route.abort());
  await line(page, "Kürbis").click();
  await page.getByRole("link", { name: t.navigation.settings, exact: true }).click();
  await signOut.click();
  await expect(question(2)).toBeVisible();
  await question(2).getByRole("button", { name: t.shopping.leaving.wait }).click();
  // Asking tries everything again.
  await page.unroute(API);
  await signOut.click();
  await expect(question(1)).toBeVisible();
  await saved(kitchen.ctx, "Kürbis", "bought");
  await question(1).getByRole("button", { name: t.shopping.leaving.confirm }).click();
  await expect(page).toHaveURL("/login");
  await page.unroute(SAID);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toHaveCount(0);
  expect(await stateOf("Milch")).toBe("have");
});

test("signing out asks about an amount as well, until its answer is there", async ({ page }) => {
  const rice = await foodNamed("Reis");
  await recordChange(kitchen.ctx, { reason: "check", foodId: rice, grams: 1500 });
  const grams = async () => (await getStock(kitchen.ctx, [rice])).get(rice)!.grams;
  await go(page, "stock");
  await row(page, "Reis").getByRole("button").first().click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: t.stock.changes })).toBeVisible();
  await page.route(SAID, (route) => route.abort());
  await sheet.getByLabel(t.stock.amount).fill("300");
  await sheet.getByRole("button", { name: t.actions.save }).click();
  await expect(sheet.getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog", { name: t.stock.closeTitle }).getByRole("button", { name: t.actions.close }).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("link", { name: t.navigation.settings, exact: true }).click();
  const signOut = page.getByRole("button", { name: t.actions.signOut });
  await expect(signOut).toBeVisible();

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const waiting = page.waitForRequest(SAID);
  await page.route(SAID, async (route) => {
    await held;
    await route.continue();
  });
  await signOut.click();
  await waiting;
  const question = page.getByRole("alertdialog", { name: plural(t.shopping.leaving.title, 1, "de-CH") });
  await expect(question).toBeVisible();
  await question.getByRole("button", { name: t.shopping.leaving.wait }).click();
  // Still on its way, and asked again.
  await signOut.click();
  await expect(question).toBeVisible();
  release();
  await expect(question).toHaveCount(0);
  expect(await grams()).toBe(300);
  await signOut.click();
  await expect(page).toHaveURL("/login");
});

test("a clock that goes back on the server does not keep the page loading", async ({ page }) => {
  let pages = 0;
  await go(page, "stock");
  await page.route(/\/vorrat(\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/("readAt\\?":\\?")[^"\\]+/g, (_, name) => `${name}2020-01-01T00:00:${String(10 + pages).padStart(2, "0")}.000Z`);
    pages += 1;
    await route.fulfill({ response, body });
  });
  await go(page, "shopping");
  await go(page, "stock");
  await expect.poll(() => pages).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(pages).toBeLessThanOrEqual(3);
  await expect(row(page, "Milch")).toBeVisible();
});
