import { expect, type Page, type Route, test } from "@playwright/test";
import { plural } from "@/i18n/format";
import { messages } from "@/messages";
import { updateFoodPrefs } from "@/server/foods";
import { getStock, recordChange, voidChange } from "@/server/stock";
import { member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { itemNamed, planShopping, startList } from "./shopping";
import { addProduct, codeOf, scanPage, scansOf, UNKNOWN } from "./scan-page";
import { API, details, line, posts, saved, sheet } from "./shopping-page";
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
  await page.getByRole("navigation").getByRole("link", { name: t.navigation[name], exact: true }).click();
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

test.describe("a scan", () => {
  const PUMPKIN = codeOf(0);
  const SCAN = "**/api/scan";
  const scanner = (page: Page) => page.getByRole("link", { name: t.scan.title, exact: true });
  const scanned = async (page: Page) => {
    await scanner(page).click();
    await expect(page.getByRole("heading", { level: 1, name: t.scan.title })).toBeVisible();
    await scanPage(page, t).type(PUMPKIN);
  };
  test.beforeEach(() => addProduct(kitchen.ctx, PUMPKIN, "Kürbis am Stück", "Kürbis", 800));

  test("is in the stock and on the list, also for somebody who goes there faster than the answer comes", async ({ page }) => {
    await page.route(SCAN, slowly);
    await go(page, "stock");
    await expect(row(page, "Kürbis")).toHaveCount(0);
    await scanned(page);
    await go(page, "stock");
    await expect(row(page, "Kürbis")).toContainText("800 g", SOON);
    await go(page, "shopping");
    await expect(line(page, "Kürbis")).toBeChecked(SOON);
  });

  test("ticks a list that is in view before the answer comes", async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(SCAN, async (route) => {
      await held;
      await route.continue();
    });
    await go(page, "shopping");
    await scanned(page);
    await go(page, "shopping");
    await expect(line(page, "Kürbis")).not.toBeChecked();
    // Right after the list was read, so that the next time is far away.
    await page.waitForResponse(API);
    answer();
    await expect(line(page, "Kürbis")).toBeChecked(SOON);
  });

  test("shows on the way back as well, and so does taking it back", async ({ page }) => {
    const scan = scanPage(page, t);
    await go(page, "stock");
    await expect(row(page, "Kürbis")).toHaveCount(0);
    await scanned(page);
    await expect(scan.line("Kürbis am Stück")).toContainText("800 g");
    await page.goBack();
    await expect(row(page, "Kürbis")).toContainText("800 g", SOON);
    await page.goForward();
    await scan.button(t.scan.takeBack, "Kürbis am Stück").click();
    await expect.poll(async () => (await itemNamed(kitchen.ctx, "Kürbis")).state).toBe("needed");
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: t.stock.title })).toBeVisible();
    // Nothing else is known about it, so it can be gone. If it was seen before, it keeps its place.
    await expect(row(page, "Kürbis").getByText("800 g")).toHaveCount(0, SOON);
    await go(page, "shopping");
    await expect(line(page, "Kürbis")).not.toBeChecked();
  });
});

test.describe("a package that is undone somewhere else", () => {
  const NAME = "Kürbis am Stück";
  const pumpkin = async () => Math.round((await getStock(kitchen.ctx, [await foodNamed("Kürbis")])).values().next().value!.grams);
  const openScreen = async (page: Page) => {
    await page.getByRole("link", { name: t.scan.title, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: t.scan.title })).toBeVisible();
  };
  /** Scans a pumpkin, which ticks the list. */
  const scanOne = async (page: Page) => {
    await openScreen(page);
    await scanPage(page, t).type(codeOf(0));
    await expect(scanPage(page, t).line(NAME)).toContainText(`800 g, ${t.scan.effects.ticked}`);
  };
  const reopened = `${t.scan.takenBack}, ${t.scan.reopened}`;
  test.beforeEach(() => addProduct(kitchen.ctx, codeOf(0), NAME, "Kürbis", 800));

  test("on the list is taken back on the scan screen, also if that is opened before the answer", async ({ page }) => {
    await go(page, "shopping");
    await scanOne(page);
    await go(page, "shopping");
    await expect(line(page, "Kürbis")).toBeChecked();
    await page.route(API, posts(slowly));
    await line(page, "Kürbis").click();
    await openScreen(page);
    const scanned = scanPage(page, t).line(NAME);
    await expect(scanned).toContainText(reopened);
    await expect(scanPage(page, t).button(t.scan.more, NAME)).toHaveCount(0);
    expect(await pumpkin()).toBe(0);
    // The next package is a line of its own, and what the first one says about the list is no longer true.
    await page.unroute(API);
    await scanPage(page, t).type(codeOf(0));
    await expect(scanned.first()).toContainText(`800 g, ${t.scan.effects.ticked}`);
    await expect(scanned.last()).toContainText(t.scan.takenBack);
    await expect(scanned.last()).not.toContainText(t.scan.reopened);
    expect(await pumpkin()).toBe(800);
  });

  test("in the stock is taken back on the scan screen", async ({ page }) => {
    await go(page, "stock");
    await scanOne(page);
    await go(page, "stock");
    await row(page, "Kürbis").getByRole("button").first().click();
    await page.getByRole("dialog").getByRole("button", { name: t.stock.undo }).click();
    await expect(page.getByRole("dialog")).toContainText(t.stock.undone.split("{")[0]!.trim());
    await page.keyboard.press("Escape");
    await openScreen(page);
    await expect(scanPage(page, t).line(NAME)).toContainText(reopened);
  });

  test("is asked about again once there is a connection", async ({ page, context }) => {
    await go(page, "shopping");
    await scanOne(page);
    await go(page, "shopping");
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "needed");
    await page.route("**/api/scan/now", (route) => route.abort());
    const asked = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/scan/now"));
    await openScreen(page);
    await asked;
    await expect(scanPage(page, t).line(NAME)).toContainText(t.scan.effects.ticked);
    await context.setOffline(true);
    await page.unroute("**/api/scan/now");
    await context.setOffline(false);
    await expect(scanPage(page, t).line(NAME)).toContainText(reopened);
  });

  test("on another phone is noticed with the next package", async ({ page }) => {
    await go(page, "shopping");
    await scanOne(page);
    const [change] = await db`select id from stock_change where food_id = ${await foodNamed("Kürbis")} and reason = 'scan'`;
    await voidChange(kitchen.ctx, change!.id);
    const scan = scanPage(page, t);
    await scan.button(t.scan.more, NAME).click();
    await expect.poll(() => scansOf("Kürbis")).toEqual([800]);
    await expect(scan.line(NAME)).toContainText("800 g");
    await expect(scan.line(NAME)).not.toContainText("2 ×");
    expect(await pumpkin()).toBe(800);
  });

  test("and then ticked by hand is not open on the list", async ({ page }) => {
    await go(page, "shopping");
    await scanOne(page);
    await go(page, "shopping");
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "needed");
    await line(page, "Kürbis").click();
    await saved(kitchen.ctx, "Kürbis", "bought");
    await openScreen(page);
    const scanned = scanPage(page, t).line(NAME);
    await expect(scanned).toContainText(t.scan.takenBack);
    await expect(scanned).not.toContainText(t.scan.reopened);
  });

  test("by a smaller amount on the list is taken back, and the other one of the line stays", async ({ page }) => {
    await go(page, "shopping");
    await scanOne(page);
    await scanPage(page, t).button(t.scan.more, NAME).click();
    await expect(scanPage(page, t).line(NAME)).toContainText("2 × 800 g");
    await expect.poll(pumpkin).toBe(1600);
    await go(page, "shopping");
    await details(page, "Kürbis").click();
    await sheet(page).getByLabel(t.shopping.grams).fill("300");
    await sheet(page).getByRole("button", { name: t.shopping.changeAmount }).click();
    await expect.poll(pumpkin).toBe(1100);
    expect(await scansOf("Kürbis")).toEqual([800]);
    await openScreen(page);
    const scanned = scanPage(page, t).line(NAME);
    await expect(scanned).not.toContainText("2 ×");
    await expect(scanned).toContainText("800 g");
    await expect(scanned).toContainText("1.1 kg");
  });
});

test("closing the page asks while a tap in the stock has no answer", async ({ page }) => {
  await go(page, "stock");
  await page.route(SAID, (route) => route.abort());
  await state(page, "Milch", "Leer").click();
  await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toBeVisible();
  const question = page.waitForEvent("dialog", { timeout: 10_000 });
  void page.close({ runBeforeUnload: true });
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await page.unroute(SAID);
  await page.getByRole("banner").getByRole("button", { name: t.plan.tryAgain }).click();
  await expect.poll(() => stateOf("Milch")).toBe("out");
  await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toHaveCount(0);
  // Nothing is asked any more.
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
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

test("signing out counts open scans with the rest, tries them again and then drops them", async ({ page }) => {
  const SCAN = "**/api/scan";
  const question = (count: number) => page.getByRole("alertdialog", { name: plural(t.shopping.leaving.title, count, "de-CH") });
  const signOut = page.getByRole("button", { name: t.actions.signOut });
  const scan = scanPage(page, t);
  await addProduct(kitchen.ctx, codeOf(0), "Kürbis am Stück", "Kürbis", 800);
  await go(page, "stock");
  await page.route(SAID, (route) => route.abort());
  await state(page, "Milch", "Leer").click();
  await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toBeVisible();
  await page.getByRole("link", { name: t.scan.title, exact: true }).click();
  await scan.type(UNKNOWN);
  await expect(scan.line(t.scan.newProduct)).toBeVisible();
  await page.route(SCAN, (route) => route.abort());
  await scan.type(codeOf(0));
  await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: t.scan.failures.lost })).toBeVisible();
  await go(page, "stock");
  await page.getByRole("link", { name: t.navigation.settings, exact: true }).click();
  await signOut.click();
  await expect(question(3)).toBeVisible();
  await question(3).getByRole("button", { name: t.shopping.leaving.wait }).click();
  await page.unroute(SCAN);
  await signOut.click();
  // The known package is booked by now. What the other one is, only a person can say.
  await expect(question(2)).toBeVisible();
  expect((await itemNamed(kitchen.ctx, "Kürbis")).state).toBe("bought");
  await question(2).getByRole("button", { name: t.shopping.leaving.confirm }).click();
  await expect(page).toHaveURL("/login");
  await page.unroute(SAID);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("banner").locator("> :first-child > * > *")).toHaveCount(0);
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
  await expect(sheet.locator("[aria-busy=true]")).toHaveCount(0);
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
