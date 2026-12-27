import { expect, type Page, test } from "@playwright/test";
import { mondayOf, todayInZurich } from "@/domain/dates";
import { messages } from "@/messages";
import { signIn, signOut } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";
import { addPackages, codeOf, scanPage, UNKNOWN } from "./scan-page";
import { planShopping, startList } from "./shopping";
import { API, line } from "./shopping-page";
import { cookbook, planWeek } from "./swiss-week";
import { isInside, lookThrough } from "./views";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", actionTimeout: 10_000 });

const t = messages["de-CH"];
const SAID = /\/vorrat\/[0-9a-f-]{36}$/;
const SCANS = "**/api/scan";
const PHONES = [
  { name: "a phone", width: 390, height: 844, text: 100 },
  { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200 },
  { name: "a wide screen", width: 1280, height: 800, text: 100 },
];
const notes = (page: Page) => page.getByRole("banner").locator("> :first-child");
const aboutStock = (page: Page) => notes(page).getByRole("alert").filter({ hasText: "Milch" }).locator("> *");
const aboutList = (page: Page) => notes(page).getByRole("status").filter({ hasText: t.shopping.trouble.unreachable }).locator("> *");
const aboutScans = (page: Page) => notes(page).getByRole("status").filter({ hasText: t.scan.toScans }).locator("> *");
const done = (page: Page) => notes(page).getByRole("status").filter({ hasText: "Reis" }).locator("> *");
const row = (page: Page, name: string) => page.locator("main li").filter({ has: page.getByText(name, { exact: true }) });
const boxOf = async (page: Page, find: (page: Page) => ReturnType<typeof notes>) => (await find(page).boundingBox())!;
/** Says it without a connection, and waits until the page knows that it got no answer. Before that, no note could be there. */
async function loseMilk(page: Page) {
  await page.route(SAID, (route) => route.abort());
  const milk = row(page, "Milch");
  await expect(milk.locator("[data-doubtful]")).toHaveCount(0);
  await milk.getByRole("button", { name: "Leer", exact: true }).click();
  await expect(milk.locator("[data-doubtful]").first()).toBeVisible();
}
/** Whether nothing lies above the middle of its first line. */
const isOnTop = (page: Page, find: (page: Page) => ReturnType<typeof notes>) =>
  find(page).evaluate((note) => {
    const { left, top, width } = note.getBoundingClientRect();
    return note.contains(document.elementFromPoint(left + width / 2, top + 20));
  });

for (const view of PHONES) {
  test(`all notes stand below each other on ${view.name}, and hide nothing for good`, async ({ page }) => {
    const kitchen = await createKitchen();
    await fillPantry(kitchen.ctx);
    await planShopping(kitchen);
    await startList(kitchen.ctx);
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await lookThrough(page, view);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const scan = scanPage(page, t);
    await scan.open();
    await scan.type(UNKNOWN);
    await expect(scan.line(t.scan.newProduct)).toBeVisible();
    const go = async (name: "shopping" | "stock" | "settings") => {
      const from = name === "settings" ? page : page.getByRole("navigation");
      await from.getByRole("link", { name: t.navigation[name], exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: t[name].title })).toBeVisible();
    };
    await go("shopping");
    const standStill = () => notes(page).evaluate((column) => Promise.all(column.getAnimations({ subtree: true }).map(({ finished }) => finished)));
    const picture = async (name: string) => {
      if (!process.env.SCREENS) return;
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({ path: `${process.env.SCREENS}/notes-${name}-${view.width}-${view.text}-${colorScheme}.png` });
      }
    };
    // Neither the list nor the stock can be reached.
    await page.route(API, (route) => route.abort());
    await line(page, "Kürbis").click();
    await expect(aboutList(page)).toBeVisible();
    await go("stock");
    await loseMilk(page);
    // One thing is wrong, so one note tells it, with one number and one way to try again.
    await expect(aboutList(page).getByText("2", { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await expect(aboutStock(page)).toHaveCount(0);
    await standStill();
    await picture("offline");
    // Whatever needs somebody has a note of its own.
    await page.unroute(SAID);
    await page.route(SAID, (route) => route.fulfill({ status: 401, json: { error: "signedOut" } }));
    await notes(page).getByRole("button", { name: t.shopping.trouble.retry, exact: true }).click();
    // What is new can be seen at once, even if older notes need all the room.
    await expect(aboutStock(page)).toBeVisible();
    expect(await isOnTop(page, aboutStock)).toBe(true);
    await standStill();
    await picture("stock");
    const [column, stock, list, scans] = [await boxOf(page, notes), await boxOf(page, aboutStock), await boxOf(page, aboutList), await boxOf(page, aboutScans)];
    expect(column.height).toBeLessThanOrEqual(view.height / 2);
    // From its upper edge on.
    expect(stock.y).toBeGreaterThanOrEqual(column.y);
    expect(list.y - stock.y - stock.height).toBeCloseTo(view.text * 0.12, 0);
    expect(scans.y - list.y - list.height).toBeCloseTo(view.text * 0.12, 0);
    if (view.text === 100) {
      for (const find of [aboutStock, aboutList, aboutScans]) {
        await expect(find(page)).toBeInViewport({ ratio: 1 });
        expect(await isOnTop(page, find)).toBe(true);
      }
    }
    await isInside(page, "body");
    // Everything in the column can be reached.
    for (const name of [t.plan.tryAgain, t.actions.dismiss, t.shopping.trouble.retry]) {
      await notes(page).getByRole("button", { name, exact: true }).click({ trial: true });
    }
    await notes(page).getByRole("link", { name: t.scan.toScans }).click({ trial: true });

    // They go along to the other pages. Only the scan screen does not need to be told of its own lines.
    await go("settings");
    for (const find of [aboutStock, aboutList, aboutScans]) await expect(find(page)).toBeVisible();
    await picture("settings");
    await isInside(page, "body");
    await notes(page).getByRole("link", { name: t.scan.toScans }).click();
    await expect(scan.line(t.scan.newProduct)).toBeVisible();
    await expect(aboutScans(page)).toHaveCount(0);
    for (const find of [aboutStock, aboutList]) await expect(find(page)).toBeVisible();
    await picture("scan");
    await isInside(page, "body");
    await go("stock");

    // The end of the page is above the notes, once the one about the scans is back and has its room.
    await expect(aboutScans(page)).toBeVisible();
    const end = () => page.locator("main").evaluate((main) => {
      scrollTo(0, document.documentElement.scrollHeight);
      return main.querySelector("details:last-of-type summary")!.getBoundingClientRect().bottom;
    });
    await expect.poll(async () => (await end()) - (await boxOf(page, notes)).y).toBeLessThanOrEqual(0);

    // What a keyboard reaches is not behind them either.
    await page.evaluate(() => scrollTo(0, 0));
    const last = page.locator("main details:last-of-type summary");
    await last.focus();
    const { y, height } = (await last.boundingBox())!;
    expect(y + height).toBeLessThanOrEqual((await boxOf(page, notes)).y + 1);

    // What was just done comes above both, and is not covered.
    await page.unroute(SAID);
    await row(page, "Reis").getByRole("button").first().click();
    await page.getByRole("dialog").getByLabel(t.stock.amount).fill("300");
    await page.getByRole("dialog").getByRole("button", { name: t.actions.save }).click();
    await expect(done(page)).toHaveText("Reis: 300 g");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await isOnTop(page, done)).toBe(true);
    await expect(done(page)).toBeInViewport({ ratio: 1 });
    await standStill();
    await picture("done");
    expect((await boxOf(page, notes)).height).toBeLessThanOrEqual(view.height / 2);

    // Without notes, their room is gone too.
    await page.unroute(API);
    await notes(page).getByRole("button", { name: t.shopping.trouble.retry, exact: true }).click();
    await expect(aboutStock(page)).toHaveCount(0);
    await notes(page).getByRole("link", { name: t.scan.toScans }).click();
    await expect(notes(page).locator("> * > *")).toHaveCount(0, { timeout: 8000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--notes"))).toBe("0px");
  });
}

test("without a connection, nothing is told twice, and what is still open then is told again", async ({ page }) => {
  const kitchen = await createKitchen();
  await fillPantry(kitchen.ctx);
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  await signIn({ page, t });
  await page.getByRole("link", { name: t.navigation.shopping, exact: true }).click();
  await page.route(API, (route) => route.abort());
  await line(page, "Kürbis").click();
  await expect(aboutList(page)).toContainText("1 Änderung wartet.");
  await expect(aboutList(page)).toContainText(t.shopping.trouble.keepOpen);
  await page.getByRole("link", { name: t.navigation.stock, exact: true }).click();
  await loseMilk(page);
  await expect(aboutList(page)).toContainText("2 Änderungen warten.");
  await expect(aboutList(page)).not.toContainText(t.shopping.trouble.keepOpen);
  await expect(aboutStock(page)).toHaveCount(0);
  // Only the list goes on by itself, so with the milk among them, nothing promises that.
  await page.getByRole("link", { name: t.navigation.shopping, exact: true }).click();
  await expect(line(page, "Kürbis")).toBeVisible();
  await expect(aboutList(page)).toContainText("2 Änderungen warten.");
  await expect(aboutList(page)).not.toContainText(t.shopping.trouble.keepOpen);

  // The list is reached again, the stock is not.
  await page.unroute(API);
  await notes(page).getByRole("button", { name: t.shopping.trouble.retry, exact: true }).click();
  await expect(aboutList(page)).toHaveCount(0);
  await expect(aboutStock(page)).toBeVisible();
  await page.unroute(SAID);
  await notes(page).getByRole("button", { name: t.plan.tryAgain, exact: true }).click();
  await expect(aboutStock(page)).toHaveCount(0);
});

test("in forced colours, an edge sets a note apart from the list below it", async ({ page }) => {
  const kitchen = await createKitchen();
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/einkauf");
  await page.route(API, (route) => route.abort());
  await line(page, "Kürbis").click();
  await expect(aboutList(page)).toHaveCSS("border-top-width", "2px");
});

test("a scan that only lacks a connection waits, and only one with a question needs somebody", async ({ page }) => {
  const kitchen = await createKitchen();
  await addPackages(kitchen.ctx);
  await planShopping(kitchen);
  await startList(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  const scan = scanPage(page, t);
  await scan.open();
  await page.route(SCANS, (route) => route.abort());
  for (const code of [codeOf(1), codeOf(2)]) {
    await scan.type(code);
    await expect(scan.line(code)).toContainText(t.scan.failures.lost);
  }
  const go = (name: "shopping" | "stock") => page.getByRole("navigation").getByRole("link", { name: t.navigation[name], exact: true }).click();
  await go("stock");
  await expect(aboutScans(page)).toContainText("2 gescannte Packungen warten auf die Verbindung.");
  await expect(aboutScans(page)).not.toContainText("brauchen dich");

  await notes(page).getByRole("link", { name: t.scan.toScans }).click();
  await page.unroute(SCANS);
  await scan.type(UNKNOWN);
  await expect(scan.line(t.scan.newProduct)).toBeVisible();
  await page.route(SCANS, (route) => route.abort());
  await go("stock");
  await expect(aboutScans(page)).toContainText("1 gescannte Packung braucht dich noch.");
  await expect(aboutScans(page)).toContainText("2 gescannte Packungen warten auf die Verbindung.");

  // Without the list as well, its note counts what waits, so this one does not.
  await page.route(API, (route) => route.abort());
  await go("shopping");
  await line(page, "Kürbis").click();
  await expect(aboutList(page)).toContainText("3 Änderungen warten.");
  await expect(aboutList(page)).not.toContainText(t.shopping.trouble.keepOpen);
  await expect(aboutScans(page)).toContainText("1 gescannte Packung braucht dich noch.");
  await expect(aboutScans(page)).not.toContainText("Verbindung");
});

for (const view of PHONES) {
  test(`the offer to undo a week stands in the same column on ${view.name}, and nothing covers it`, async ({ page }) => {
    const kitchen = await createKitchen();
    await fillPantry(kitchen.ctx, { Milch: { is: "low" } });
    await planWeek(kitchen, await cookbook(kitchen.ctx), mondayOf(todayInZurich()));
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await lookThrough(page, view);
    await page.goto("/vorrat");
    await page.route(SAID, (route) => route.abort());
    await row(page, "Milch").getByRole("button", { name: "Leer", exact: true }).click();
    await expect(aboutStock(page)).toBeVisible();
    await page.getByRole("link", { name: t.navigation.week, exact: true }).click();
    await page.getByRole("link", { name: t.week.forward }).click();
    await page.getByRole("button", { name: t.takeOver.title }).click();
    await page.getByRole("dialog").getByRole("button", { name: /\d+ Mahlzeiten übernehmen/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // It gets the focus, and all of it can be seen although there is an older note.
    const undo = notes(page).getByRole("button", { name: t.takeOver.undo });
    const offer = (page: Page) => notes(page).getByRole("status").filter({ hasText: "übernommen" }).locator("> *");
    await expect(undo).toBeFocused();
    await expect(offer(page)).toBeInViewport({ ratio: 1 });
    expect(await isOnTop(page, offer)).toBe(true);
    const column = await boxOf(page, notes);
    expect(column.height).toBeLessThanOrEqual(view.height / 2);
    await expect(async () => {
      const [first, second] = [await boxOf(page, offer), await boxOf(page, aboutStock)];
      expect(second.y - first.y - first.height).toBeCloseTo(view.text * 0.12, 0);
    }).toPass();
    if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/notes-offer-${view.width}-${view.text}-light.png` });
    await isInside(page, "body");

    // The last meal of the week can be scrolled out from under it.
    const end = await page.locator("main").evaluate((main) => {
      scrollTo(0, document.documentElement.scrollHeight);
      // Not what a closed day hides.
      const controls = [...main.querySelectorAll("a, button")].filter((control) => control.checkVisibility({ visibilityProperty: true }));
      return Math.max(...controls.map((control) => control.getBoundingClientRect().bottom));
    });
    expect(end).toBeLessThanOrEqual(column.y);

    // What is said afterwards takes its place, above the older note.
    await undo.click();
    const undone = (page: Page) => notes(page).getByRole("status").filter({ hasText: t.takeOver.undone }).locator("> *");
    await expect(undone(page)).toBeInViewport({ ratio: 1 });
    expect(await isOnTop(page, undone)).toBe(true);
    await expect(offer(page)).toHaveCount(0);
    await expect(aboutStock(page)).toBeAttached();
  });
}

test("whatever speaks to screen readers is there before it says something, and has a box", async ({ page }) => {
  await createKitchen();
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  // What has no box is not found by its role, and not every screen reader knows it.
  await expect(notes(page).getByRole("alert")).toHaveCount(2);
  await expect(notes(page).getByRole("status")).toHaveCount(4);
  await expect(notes(page).locator("[role] *")).toHaveCount(0);
});

test("the page that the server has sent stays, and is not drawn a second time", async ({ page }) => {
  await fillPantry((await createKitchen()).ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      // It can still wait outside its place.
      document.querySelector("h1")!.setAttribute("data-sent", "yes");
    });
  });
  await page.goto("/vorrat");
  await row(page, "Milch").getByRole("button", { name: "Da", exact: true }).click();
  await expect(page.locator("main h1")).toHaveAttribute("data-sent", "yes");
});

test("signing out is no fault for the notes, which are measured once more as they go", async ({ page }) => {
  await createKitchen();
  const faults: string[] = [];
  page.on("pageerror", ({ message }) => faults.push(message));
  // As if the browser always drew the page right after the notes are gone, and before React has cleared up.
  await page.addInitScript(() => {
    window.ResizeObserver = class extends ResizeObserver {
      constructor(private measure: ResizeObserverCallback) {
        super(measure);
      }
      observe(element: Element) {
        super.observe(element);
        const leaving = new MutationObserver(() => {
          if (element.isConnected) return;
          leaving.disconnect();
          this.measure([], this);
        });
        leaving.observe(document, { childList: true, subtree: true });
      }
    };
  });
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await signOut({ page, t });
  await expect(page.getByLabel(t.fields.email)).toBeVisible();
  expect(faults).toEqual([]);
});
