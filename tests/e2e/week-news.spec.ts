import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { deleteMeal, saveMeal } from "@/server/plan";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook, type RecipeName } from "./swiss-week";
import { dayOf, openDay } from "./week-page";

// A week that stays open, on the tablet in the kitchen, while others plan as well.

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const monday = addDays(mondayOf(todayInZurich()), 7);

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  recipes = await cookbook(kitchen.ctx);
  await page.clock.install();
});

const cook = (recipe: RecipeName, weekday: number) =>
  saveMeal(kitchen.ctx, {
    type: "recipe", date: addDays(monday, weekday), slot: "abendessen", recipeId: recipes[recipe], eaters: [kitchen.beat], guests: 0, servingsToCook: 1,
  });
/** Where the week shows a dish: in its closed day or, once that is open, as a button. */
const meal = (page: Page, name: RegExp) => page.locator("[data-week]").getByText(name).filter({ visible: true });
const sheet = (page: Page) => page.getByRole("dialog");
const add = (page: Page, day: string) => page.getByRole("button", { name: fill(t.week.add, { day }) });

/** Opens the week, and counts how often it asks for news from then on. */
async function open(page: Page) {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/?woche=${monday}`);
  await expect(dayOf(page, monday)).toBeVisible();
  // Before React has taken over, a jump of the clock would pass without anybody asking.
  await page.waitForFunction(() => Object.keys(document.querySelector("[data-week]")!).some((key) => key.startsWith("__react")));
  const asked: string[] = [];
  page.on("request", (request) => void (new URL(request.url()).pathname === "/plan/woche" && asked.push(request.url())));
  return asked;
}
const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
/** A jump, and not every second of it: the app would give up on an answer that takes no more than a moment. */
const minute = (page: Page) => page.clock.fastForward(61_000);

test("shows what others plan, change and delete, without a touch", async ({ page }) => {
  const dish = await cook("magronen", 0);
  const asked = await open(page);
  await cook("curry", 2);
  await minute(page);
  await expect(meal(page, /Pouletcurry/)).toBeVisible();
  await deleteMeal(kitchen.ctx, dish, { version: 1, withLeftovers: false });
  await minute(page);
  await expect(meal(page, /Älplermagronen/)).toHaveCount(0);
  expect(asked).toHaveLength(2);
});

test("moves nothing on the screen, and keeps the focus", async ({ page }) => {
  await cook("magronen", 3);
  const dish = await cook("dal", 4);
  for (const weekday of [5, 6]) await cook("suppe", weekday);
  // So low that the week can be scrolled, also while all of its days are closed.
  await page.setViewportSize({ width: 390, height: 400 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await openDay(page, addDays(monday, 4));
  // The day that opens comes into view first.
  await page.waitForTimeout(300);
  const focused = page.getByRole("region").getByRole("button", { name: /Rote-Linsen-Dal/ });
  await focused.evaluate((element) => element.focus({ preventScroll: true }));
  await page.evaluate(() => scrollTo({ top: 80, behavior: "instant" }));
  const boxOf = (weekday: number) => dayOf(page, addDays(monday, weekday)).evaluate((day) => day.getBoundingClientRect().toJSON() as DOMRect);
  const [first, thursday] = [await boxOf(0), await boxOf(3)];
  /** But for the part of a pixel that no browser scrolls. */
  const expectInPlace = async () => expect(Math.abs((await boxOf(3)).top - thursday.top)).toBeLessThan(1);
  // Above what is in view, so that everything below would slide.
  await cook("stroganoff", 0);
  await saveMeal(kitchen.ctx, { type: "note", date: monday, slot: "mittagessen", text: "Resten vom Fest", eaters: [kitchen.mia] });
  await minute(page);
  await expect(dayOf(page, monday)).toContainText("Resten vom Fest");
  expect((await boxOf(0)).height).toBeGreaterThan(first.height);
  await expect(focused).toBeFocused();
  await page.waitForTimeout(300);
  await expectInPlace();
  // The meal with the focus goes. Its day keeps it.
  await deleteMeal(kitchen.ctx, dish, { version: 1, withLeftovers: false });
  await minute(page);
  await expect(focused).toHaveCount(0);
  await expect(add(page, "Freitag")).toBeFocused();
  await expectInPlace();
});

test("waits until nobody touches the week", async ({ page }) => {
  await open(page);
  await cook("curry", 0);
  await page.clock.runFor(59_000);
  await page.getByRole("heading", { level: 1 }).tap();
  const answer = page.waitForResponse(/\/plan\/woche/);
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 2000));
  await answer;
  await expect(meal(page, /Pouletcurry/)).toHaveCount(0);
  await page.clock.runFor(4000);
  await expect(meal(page, /Pouletcurry/)).toBeAttached();
});

test("whoever comes back sees the news at once, but a short look away asks for nothing", async ({ page }) => {
  const asked = await open(page);
  await cook("curry", 2);
  await page.clock.runFor(2000);
  await comeBack(page);
  await page.clock.runFor(1000);
  expect(asked).toHaveLength(0);
  await page.clock.runFor(12_000);
  await comeBack(page);
  await expect(meal(page, /Pouletcurry/)).toBeAttached();
  await comeBack(page);
  expect(asked).toHaveLength(1);
});

test("a finger that stays on the week holds it, also after it has moved it", async ({ page }) => {
  for (const weekday of [3, 4, 5, 6]) await cook("suppe", weekday);
  await page.setViewportSize({ width: 390, height: 640 });
  await open(page);
  await openDay(page, addDays(monday, 3));
  await cook("curry", 2);
  const finger = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    finger.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] });
  await touch("touchStart", 500);
  for (const y of [460, 420, 380, 340]) await touch("touchMove", y);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  const answer = page.waitForResponse(/\/plan\/woche/);
  await minute(page);
  await answer;
  await page.clock.runFor(10_000);
  await expect(meal(page, /Pouletcurry/)).toHaveCount(0);
  await touch("touchEnd");
  await page.clock.runFor(7000);
  await expect(meal(page, /Pouletcurry/)).toBeAttached();
});

test("so does a button of the mouse that is held down", async ({ page }) => {
  await open(page);
  await cook("curry", 2);
  await page.getByRole("heading", { level: 1 }).hover();
  await page.mouse.down();
  const answer = page.waitForResponse(/\/plan\/woche/);
  await minute(page);
  await answer;
  await page.clock.runFor(10_000);
  await expect(meal(page, /Pouletcurry/)).toHaveCount(0);
  await page.mouse.up();
  await page.clock.runFor(7000);
  await expect(meal(page, /Pouletcurry/)).toBeAttached();
});

test("asks nothing while a sheet is open, nor in the background, and leaves the sheet alone", async ({ page }) => {
  const asked = await open(page);
  await add(page, "Montag").click();
  await sheet(page).getByRole("button", { name: t.plan.note, exact: true }).click();
  await sheet(page).getByLabel(t.plan.noteText).fill("Fondue bei Oma");
  await cook("curry", 2);
  await minute(page);
  await minute(page);
  expect(asked).toHaveLength(0);
  await expect(sheet(page).getByLabel(t.plan.noteText)).toHaveValue("Fondue bei Oma");
  await page.evaluate(() => Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }));
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await minute(page);
  expect(asked).toHaveLength(0);
});

test("an answer that comes after a sheet was opened changes nothing", async ({ page }) => {
  await open(page);
  let release = () => {};
  const isReleased = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/plan/woche*", async (route) => {
    await isReleased;
    await route.continue();
  });
  await cook("curry", 2);
  const asking = page.waitForRequest("**/plan/woche*");
  await minute(page);
  await asking;
  await add(page, "Montag").click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  const answer = page.waitForResponse("**/plan/woche*");
  release();
  await answer;
  await page.clock.runFor(5000);
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  await expect(page.locator("section", { hasText: "Mittwoch" })).not.toContainText("Pouletcurry");
});

test("without a connection, the week stays as it is", async ({ page, context }) => {
  await cook("magronen", 0);
  await open(page);
  await context.setOffline(true);
  await minute(page);
  await minute(page);
  await expect(meal(page, /Älplermagronen/)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`woche=${monday}`));
  await context.setOffline(false);
  await cook("curry", 2);
  await minute(page);
  await expect(meal(page, /Pouletcurry/)).toBeAttached();
});

test("whoever is signed out meanwhile keeps the week, and comes to the login with the next tap", async ({ page }) => {
  await cook("magronen", 0);
  await open(page);
  await db`delete from session`;
  await minute(page);
  await page.waitForTimeout(1000);
  await expect(meal(page, /Älplermagronen/)).toBeVisible();
  await add(page, "Dienstag").click();
  await expect(page).toHaveURL("/login");
});

test("whoever comes back to an open sheet finds what they have typed, also without a connection or a session", async ({ page, context }) => {
  await open(page);
  await add(page, "Montag").click();
  await sheet(page).getByRole("button", { name: t.plan.note, exact: true }).click();
  await sheet(page).getByLabel(t.plan.noteText).fill("Fondue bei Oma");
  const isKeptAfterAWhile = async () => {
    await page.clock.fastForward(12_000);
    await comeBack(page);
    await page.waitForTimeout(1000);
    await expect(sheet(page).getByLabel(t.plan.noteText)).toHaveValue("Fondue bei Oma");
  };
  await context.setOffline(true);
  await isKeptAfterAWhile();
  await context.setOffline(false);
  await db`delete from session`;
  await isKeptAfterAWhile();
  await sheet(page).getByRole("button", { name: t.plan.submit }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.signedOut);
});
