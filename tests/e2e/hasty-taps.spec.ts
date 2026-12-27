import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
import { openMenu } from "./meal-page";
import { createKitchen } from "./recipes";
import { cookbook, planWeek } from "./swiss-week";
import { weighed } from "./weights";
import { openDay } from "./week-page";

// Whoever taps twice has not read what the first tap has opened. So the second one must not answer it.

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** Between two taps of a finger, in milliseconds. */
const PAUSES = [80, 150, 250, 400];

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const question = (page: Page) => page.getByRole("alertdialog");
const sheet = (page: Page) => page.getByRole("dialog");
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });

const hasUser = async (person: string) => (await db`select 1 from person where id = ${person} and user_id is not null`).length > 0;

const weights = async () => (await db`select 1 from weight where person_id = ${kitchen.anna}`).length;

/** A dish without leftovers, in the week after this one, or in another one. */
async function planned(page: Page, weeks = 1) {
  const monday = addDays(mondayOf(todayInZurich()), 7 * weeks);
  const recipes = await cookbook(kitchen.ctx);
  await planWeek(kitchen, recipes, monday);
  await page.goto(`/?woche=${monday}`);
  await openDay(page, monday);
  const statusOf = async () => (await db`select status from planned_meal where recipe_id = ${recipes.suppe}`)[0]?.status;
  // What is planned for the past has been cooked as soon as somebody opens the week.
  expect(await statusOf()).toBe(weeks < 0 ? "cooked" : "planned");
  return { meal: page.getByRole("button", { name: /Kürbissuppe/ }), statusOf };
}

/** Scrolls `opener` to where `dangerous` appears, and returns a point that lies on both. */
async function pointOnBoth(page: Page, opener: Locator, dangerous: Locator) {
  await opener.click();
  // Not while it still rises.
  await dangerous.click({ trial: true });
  const target = (await dangerous.boundingBox())!;
  await page.keyboard.press("Escape");
  await expect(dangerous).toHaveCount(0);
  await opener.evaluate((element, middle) => {
    let scroller = element.parentElement!;
    while (scroller !== document.body && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement!;
    const content = scroller === document.body ? document.querySelector("main")! : (scroller.firstElementChild as HTMLElement);
    content.style.paddingBlock = "1000px";
    const { top, height } = element.getBoundingClientRect();
    (scroller === document.body ? window : scroller).scrollBy({ top: top + height / 2 - middle, behavior: "instant" });
  }, target.y + target.height / 2);
  const from = (await opener.boundingBox())!;
  const [left, right] = [Math.max(from.x, target.x), Math.min(from.x + from.width, target.x + target.width)];
  expect(right - left).toBeGreaterThan(20);
  const [x, y] = [(left + right) / 2, target.y + target.height / 2];
  // Nothing else may lie there, such as the navigation.
  expect(await opener.evaluate((element, [x, y]) => element.contains(document.elementFromPoint(x!, y!)), [x, y])).toBe(true);
  return { x, y };
}

/** Two taps on the same place open `dangerous` and leave it alone, but a tap after that counts. */
async function expectCalm(page: Page, opener: Locator, dangerous: Locator, isUntouched: () => Promise<boolean>) {
  const { x, y } = await pointOnBoth(page, opener, dangerous);
  for (const pause of PAUSES) {
    await test.step(`${pause} ms between the taps`, async () => {
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(pause);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(700);
      await expect(dangerous).toBeVisible();
      expect(await isUntouched()).toBe(true);
    });
    if (pause === PAUSES.at(-1)) break;
    await page.keyboard.press("Escape");
    await expect(dangerous).toHaveCount(0);
  }
  await page.touchscreen.tap(x, y);
  await expect.poll(isUntouched).toBe(false);
}

test("the question about a login", async ({ page }) => {
  await page.goto(`/einstellungen/personen/${kitchen.beat}`);
  const hasLogin = () => hasUser(kitchen.beat);
  expect(await hasLogin()).toBe(true);
  await expectCalm(page, button(page, t.person.remove), button(question(page), t.person.remove), hasLogin);
});

test("the question about all weights", async ({ page }) => {
  await weighed(kitchen.anna, { 0: 71, 1: 71.2 });
  await page.goto("/einstellungen/gewicht");
  await expectCalm(page, button(page, t.weight.removeAll), button(question(page), t.weight.removeAll), async () => (await weights()) === 2);
});

test("the question about changes that are not saved, above the sheet of a meal", async ({ page }) => {
  const { meal } = await planned(page);
  await meal.click();
  await button(sheet(page), t.plan.moreGuests).click();
  const recipe = sheet(page).getByRole("link", { name: t.plan.viewRecipe });
  await expectCalm(page, recipe, button(question(page), t.plan.leave), async () => !page.url().includes("/rezepte/"));
});

test("the question that the menu of a meal opens", async ({ page }) => {
  const { meal, statusOf } = await planned(page);
  await meal.click();
  const remove = page.getByRole("menuitem", { name: t.plan.remove });
  const answer = button(question(page), t.plan.remove);
  const middleOf = async (element: Locator) => {
    await element.click({ trial: true });
    const { x, y, width, height } = (await element.boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };
  const reopen = async () => {
    await openMenu(page, t);
    return middleOf(remove);
  };
  // The question comes from below, so on a phone of the right height, its answer lies where the menu was.
  const height = await (async () => {
    for (let height = page.viewportSize()!.height, tries = 0; tries < 6; tries++) {
      await page.setViewportSize({ width: 390, height: Math.round(height) });
      const { y } = await reopen();
      await remove.click();
      const away = y - (await middleOf(answer)).y;
      await page.keyboard.press("Escape");
      await expect(answer).toHaveCount(0);
      if (Math.abs(away) < 15) return height;
      height += away;
    }
    throw new Error("They never lie above each other");
  })();
  expect(height).toBeGreaterThan(400);
  for (const pause of PAUSES) {
    await test.step(`${pause} ms between the taps`, async () => {
      const { x, y } = await reopen();
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(pause);
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(700);
      await expect(answer).toBeVisible();
      expect(await statusOf()).toBe("planned");
      await page.keyboard.press("Escape");
      await expect(answer).toHaveCount(0);
    });
  }
});

test("the sheet of a past meal, where one tap marks it", async ({ page }) => {
  const { meal, statusOf } = await planned(page, -1);
  await expectCalm(page, meal, button(sheet(page), t.week.skipped), async () => (await statusOf()) === "cooked");
});

test("the sheet of a weight on a tablet, where one tap deletes it", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await weighed(kitchen.anna, { 0: 71, 1: 71.2 });
  await page.goto("/einstellungen/gewicht");
  const entry = page.getByRole("region", { name: t.weight.entries }).getByRole("button").first();
  await expectCalm(page, entry, button(sheet(page), t.weight.remove), async () => (await weights()) === 2);
});

test("a sheet scrolls and can be closed at once", async ({ page }) => {
  const { meal } = await planned(page);
  await meal.click();
  await expect(sheet(page)).toBeVisible();
  // As if no time went by at all.
  await page.evaluate(() => document.getAnimations().forEach((animation) => ((animation.currentTime = 0), animation.pause())));
  const hit = await button(sheet(page), t.plan.menu).evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return getComputedStyle(document.elementFromPoint(left + width / 2, top + height / 2)!).overflowY;
  });
  expect(hit).toBe("auto");
  await button(sheet(page), t.actions.close).click();
  await expect(sheet(page)).toHaveCount(0);
});

test("the keyboard does not wait", async ({ page }) => {
  await page.goto(`/einstellungen/personen/${kitchen.beat}`);
  await button(page, t.person.remove).press("Enter");
  await expect(button(question(page), t.actions.cancel)).toBeFocused();
  // As if no time went by at all.
  await page.evaluate(() => document.getAnimations().forEach((animation) => animation.pause()));
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(question(page)).toHaveCount(0);
  await expect.poll(() => hasUser(kitchen.beat)).toBe(false);
});
