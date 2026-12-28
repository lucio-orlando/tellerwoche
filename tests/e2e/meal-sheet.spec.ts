import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { fill, formatDate } from "@/i18n/format";
import { messages } from "@/messages";
import { setMealStatus } from "@/server/meal-status";
import { saveMeal } from "@/server/plan";
import { recordChange } from "@/server/stock";
import { db } from "./db";
import { signIn } from "./household";
import { chooseInMenu, openMenu } from "./meal-page";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed, type RecipeName } from "./swiss-week";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const thisMonday = mondayOf(todayInZurich());
/** Next week, so that every day of it lies ahead whenever the tests run. */
const monday = addDays(thisMonday, 7);
const lastMonday = addDays(thisMonday, -7);
const [tuesday, wednesday] = [addDays(monday, 1), addDays(monday, 2)];
const weekUrl = `/?woche=${monday}`;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await db`update person set goals_visible = true`;
  recipes = await cookbook(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const day = (page: Page, name: string) => page.getByRole("region", { name });
const addTo = (page: Page, name: string) => page.getByRole("button", { name: fill(t.week.add, { day: name }) });
const sheet = (page: Page) => page.getByRole("dialog");
const dish = (page: Page, name = "Dienstag") => day(page, name).getByRole("button", { name: /Älplermagronen/ });
const press = (scope: Locator, name: string | RegExp) => scope.getByRole("button", { name, exact: typeof name === "string" }).click();
const choose = (page: Page, name: string) => chooseInMenu(page, t, name);
const group = (page: Page, name: string) => sheet(page).getByRole("group", { name });
/** What the week says for a moment after a change. */
const note = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const isClosed = (page: Page) => expect(sheet(page)).toHaveCount(0);
const written = (date: string) => formatDate(new Date(`${date}T12:00:00Z`), "de-CH", { weekday: "long", day: "numeric", month: "long" });

type Change = { id?: string; version?: number; date?: string; slot?: Slot; eaters?: string[]; guests?: number; servingsToCook?: number; recipe?: RecipeName };
/** Plans a dish for Anna and Beat on Tuesday evening, without the screen. */
const cook = ({ recipe = "magronen", ...more }: Change = {}) =>
  saveMeal(kitchen.ctx, {
    type: "recipe", date: tuesday, slot: "abendessen", recipeId: recipes[recipe], eaters: [kitchen.anna, kitchen.beat], guests: 0, servingsToCook: 2, ...more,
  });
/** Two of four servings of it, on Wednesday at noon. */
const planRest = (sourceMealId: string) =>
  saveMeal(kitchen.ctx, {
    type: "leftover", date: wednesday, slot: "mittagessen", sourceMealId, shares: { [kitchen.anna]: 2500, [kitchen.beat]: 2500 },
  });

/** From another page to the week, so that it shows where going back leads. */
async function comeFromRecipes(page: Page) {
  await page.goto("/rezepte");
  await page.goto(weekUrl);
  await openDay(page, tuesday);
}

/** Holds back what the server answers to the next change, until the returned function is called. */
async function holdAnswers(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  });
  return release;
}

test.describe("the back button of a phone", () => {
  test("closes the sheet, and only then leaves the week", async ({ page }) => {
    await cook();
    await comeFromRecipes(page);
    await dish(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await isClosed(page);
    await expect(page).toHaveURL(weekUrl);
    await expect(dish(page)).toBeFocused();
    // Forward leads to nothing that is still there.
    await page.goForward();
    await isClosed(page);
    await dish(page).click();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await isClosed(page);
    await page.goBack();
    await expect(page).toHaveURL("/rezepte");
  });

  const waysToClose: [string, (page: Page) => Promise<void>][] = [
    ["Escape", (page) => page.keyboard.press("Escape")],
    ["the button in the corner", (page) => press(sheet(page), t.actions.close)],
    ["saving", async (page) => {
      await press(sheet(page), t.plan.moreGuests);
      await press(sheet(page), t.actions.save);
    }],
    ["loading the page again", async (page) => {
      await page.reload();
      await openDay(page, tuesday);
      await expect(dish(page)).toBeVisible();
    }],
  ];
  for (const [name, close] of waysToClose) {
    test(`needs no second press after ${name}`, async ({ page }) => {
      await cook();
      await comeFromRecipes(page);
      const isEntryOfSheet = () => page.evaluate(() => "sheet" in (history.state ?? {}));
      await dish(page).click();
      await expect(sheet(page)).toBeVisible();
      await expect.poll(isEntryOfSheet).toBe(true);
      await close(page);
      await isClosed(page);
      await expect(page).toHaveURL(weekUrl);
      // The entry of the sheet is taken back a moment later.
      await expect.poll(isEntryOfSheet).toBe(false);
      await page.waitForTimeout(300);
      await page.goBack();
      await expect(page).toHaveURL("/rezepte");
    });
  }

  test("comes back from a recipe to the week", async ({ page }) => {
    await cook();
    await comeFromRecipes(page);
    await dish(page).click();
    await sheet(page).getByRole("link", { name: t.plan.viewRecipe }).click();
    await expect(page.getByRole("heading", { level: 1, name: /Älplermagronen/ })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(weekUrl);
    await expect(dish(page)).toBeVisible();
    await isClosed(page);
    await page.goBack();
    await expect(page).toHaveURL("/rezepte");
  });

  test("closes only the menu or the question above the sheet", async ({ page }) => {
    await cook();
    await comeFromRecipes(page);
    await dish(page).click();
    await openMenu(page, t);
    await page.goBack();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await choose(page, t.plan.remove);
    const question = page.getByRole("alertdialog");
    await expect(question).toBeVisible();
    await page.goBack();
    await expect(question).toHaveCount(0);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await isClosed(page);
    await expect(page).toHaveURL(weekUrl);
    await page.goBack();
    await expect(page).toHaveURL("/rezepte");
  });

  test("a sheet that opens again right away stays open", async ({ page }) => {
    await cook();
    await comeFromRecipes(page);
    await dish(page).click();
    await page.keyboard.press("Escape");
    await dish(page).click();
    await page.waitForTimeout(300);
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await isClosed(page);
    await expect(page).toHaveURL(weekUrl);
  });
});

test("who eats and how much is in view at once, and the day opens where somebody asks for it", async ({ page }) => {
  await cook({ eaters: [kitchen.anna, kitchen.beat, kitchen.mia], servingsToCook: 3 });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).press("Enter");
  for (const name of [t.plan.who, t.plan.guests, t.plan.cook]) await expect(group(page, name)).toBeInViewport({ ratio: 1 });
  for (const name of [t.cooking.title, t.plan.viewRecipe]) await expect(sheet(page).getByRole("link", { name })).toBeInViewport({ ratio: 1 });
  await expect(sheet(page).getByRole("button", { name: t.plan.menu })).toBeInViewport({ ratio: 1 });
  await expect(sheet(page).getByRole("radio")).toHaveCount(0);

  const menu = sheet(page).getByRole("button", { name: t.plan.menu });
  const change = sheet(page).getByRole("button", { name: t.plan.changeWhen });
  await expect(change).toHaveCount(0);
  // Also for whoever has scrolled down before.
  await group(page, t.plan.cook).evaluate((row) => row.scrollIntoView({ block: "start" }));
  await menu.press("Enter");
  await page.keyboard.press("Enter");
  await expect(change).toHaveAttribute("aria-expanded", "true");
  await expect(change).toBeFocused();
  await expect(group(page, t.plan.day)).toBeInViewport({ ratio: 1 });
  await expect(group(page, t.plan.slot)).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(sheet(page).getByRole("button", { name: t.plan.earlierDays })).toBeFocused();
  await change.press("Enter");
  await expect(sheet(page).getByRole("radio")).toHaveCount(0);
  // The button is gone with them, and the focus is back where they came from.
  await expect(menu).toBeFocused();
});

/** The words of the menu, from top to bottom. */
const inMenu = (page: Page) => page.getByRole("menuitem");

test("everything that was in the sheet of a meal can be reached, and one button is the main one", async ({ page }) => {
  await cook({ servingsToCook: 4 });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  for (const name of [t.cooking.title, t.plan.viewRecipe]) await expect(sheet(page).getByRole("link", { name })).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: t.plan.planLeftover })).toBeVisible();
  // Nothing has changed, so there is nothing to save.
  const save = sheet(page).getByRole("button", { name: t.actions.save });
  await expect(save).toHaveCount(0);
  await openMenu(page, t);
  await expect(inMenu(page)).toHaveText([t.plan.changeWhen, t.plan.chooseAgain, t.plan.mark.cooked, t.plan.skip, t.plan.remove]);
  await page.keyboard.press("Escape");
  await press(sheet(page), t.plan.moreGuests);
  await expect(save).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: t.plan.planLeftover })).toHaveCount(0);
  const surfaceOf = (button: Locator) => button.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect.poll(() => surfaceOf(sheet(page).getByRole("link", { name: t.cooking.title }))).toBe(await surfaceOf(sheet(page).getByRole("link", { name: t.plan.viewRecipe })));
  expect(await surfaceOf(save)).not.toBe(await surfaceOf(sheet(page).getByRole("link", { name: t.plan.viewRecipe })));
  await press(sheet(page), t.plan.fewerGuests);
  await expect(save).toHaveCount(0);
});

for (const { status, ...size } of [
  { width: 390, height: 844, status: "planned" }, { width: 1280, height: 800, status: "planned" }, { width: 390, height: 844, status: "skipped" },
] as const) {
  test(`the button that saves a ${status} meal does not come up under a finger at ${size.width} pixels`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await cook();
    if (status === "skipped") await setMealStatus(kitchen.ctx, id, status, { version: 1, removeLeftovers: false });
    await page.goto(weekUrl);
    await openDay(page, tuesday);
    await dish(page).click();
    const more = sheet(page).getByRole("button", { name: t.plan.moreGuests });
    const bottomOfBody = () => more.evaluate((element) => {
      let scroller = element.parentElement!;
      while (getComputedStyle(scroller).overflowY !== "auto") scroller = scroller.parentElement!;
      return scroller.getBoundingClientRect().bottom;
    });
    // Not while the sheet still rises.
    await more.click({ trial: true });
    const before = await bottomOfBody();
    await more.click();
    const save = sheet(page).getByRole("button", { name: t.actions.save });
    await expect(save).toBeVisible();
    expect(await bottomOfBody()).toBe(before);
    expect((await save.boundingBox())!.y).toBeGreaterThanOrEqual(before);
  });
}

test("a screen reader hears once who gets how much, the guests as well", async ({ page }) => {
  await cook({ guests: 2, servingsToCook: 5 });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await expect(sheet(page).getByRole("listitem").filter({ hasText: "Anna" })).toHaveCount(1);
  await expect(group(page, t.plan.guests)).toContainText("2 Portionen");
  await expect(sheet(page).getByText(/übrig$/)).toBeVisible();
});

test("a leftover becomes nothing else, and is eaten rather than cooked", async ({ page }) => {
  await planRest(await cook({ servingsToCook: 4 }));
  await page.goto(weekUrl);
  await openDay(page, wednesday);
  await dish(page, "Mittwoch").click();
  await openMenu(page, t);
  await expect(inMenu(page)).toHaveText([t.plan.changeWhen, t.plan.mark.eaten, t.plan.skip, t.plan.remove]);
});

test("a meal of the past is marked in sight, and the menu has the rest", async ({ page }) => {
  await cook({ date: lastMonday });
  await page.goto(`/?woche=${lastMonday}`);
  await openDay(page, lastMonday);
  await dish(page, "Montag").click();
  await expect(group(page, t.plan.status)).toBeInViewport({ ratio: 1 });
  await expect(group(page, t.plan.status).getByRole("button", { name: t.week.cooked })).toHaveAttribute("aria-pressed", "true");
  await openMenu(page, t);
  await expect(inMenu(page)).toHaveText([t.plan.changeWhen, t.plan.chooseAgain, t.plan.remove]);
});

test("the menu of a meal works with the keyboard, and Escape closes only the menu", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  const dots = sheet(page).getByRole("button", { name: t.plan.menu });
  await dots.press("Enter");
  await expect(inMenu(page).first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(inMenu(page).last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  await expect(dots).toBeFocused();
  // A question gives the focus back to the dots as well.
  await page.keyboard.press("Space");
  await expect(inMenu(page).first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(inMenu(page).last()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(dots).toBeFocused();
  await page.keyboard.press("Escape");
  await isClosed(page);
  expect(await db`select status from planned_meal`).toEqual([{ status: "planned" }]);
});

test("Escape closes only the question, also in the moment it appears", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await openMenu(page, t);
  // Radix needs another moment to notice that there is something above the sheet. Nobody could press the key in time here.
  await page.evaluate(() => {
    new MutationObserver((_, observer) => {
      if (!document.querySelector("[role=alertdialog]")) return;
      observer.disconnect();
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      document.body.dataset.pressed = "";
    }).observe(document.body, { childList: true, subtree: true });
  });
  await inMenu(page).last().click();
  await expect(page.locator("body[data-pressed]")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(sheet(page).getByRole("button", { name: t.plan.menu })).toBeFocused();
  await page.keyboard.press("Escape");
  await isClosed(page);
});

test("the keyboard brings the last control of a sheet into view, also when it comes from the first one", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).press("Enter");
  await sheet(page).getByRole("button", { name: t.actions.close }).focus();
  await page.keyboard.press("Shift+Tab");
  const last = sheet(page).getByRole("button", { name: t.plan.moreGuests });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(sheet(page).getByRole("button", { name: t.actions.close })).toBeFocused();
});

test("on a wide screen, a tap beside the sheet closes only the menu that is open in it", async ({ page }) => {
  await cook();
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto(weekUrl);
  await dish(page).click();
  await openMenu(page, t);
  expect((await sheet(page).boundingBox())!.x).toBeGreaterThan(40);
  await page.touchscreen.tap(20, 450);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  // For some milliseconds, Radix does not notice another tap. No finger is that fast, but this test can be.
  await expect(async () => {
    await page.touchscreen.tap(20, 450);
    await expect(sheet(page)).toHaveCount(0, { timeout: 1000 });
  }).toPass();
});

test("a tap beside the menu closes it and presses nothing else", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await openMenu(page, t);
  const { x, y } = (await page.locator("[role=dialog] a").filter({ hasText: t.cooking.title }).boundingBox())!;
  // What the click at the end of the tap hits. The page that a link leads to would only come later.
  const hit = await page.evaluateHandle(() => ({
    control: new Promise<string>((resolve) =>
      addEventListener("click", ({ target }) => resolve((target as Element).closest("a, button")?.textContent ?? "nothing"), { capture: true, once: true }),
    ),
  }));
  await page.touchscreen.tap(x + 20, y + 20);
  expect(await hit.evaluate(({ control }) => control)).toBe("nothing");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  await expect(page).toHaveURL(weekUrl);
  // The next one counts again.
  await page.touchscreen.tap(x + 20, y + 20);
  await expect(page).toHaveURL(/kochen/);
});

test("only what is still planned can be cooked", async ({ page }) => {
  await setMealStatus(kitchen.ctx, await cook(), "cooked", { version: 1, removeLeftovers: false });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await expect(sheet(page).getByRole("link", { name: t.plan.viewRecipe })).toBeVisible();
  await expect(sheet(page).getByRole("link", { name: t.cooking.title })).toHaveCount(0);
});

test("a recipe is only opened without the changes if somebody wants that", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await sheet(page).getByRole("link", { name: t.plan.viewRecipe }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toHaveAccessibleName(t.plan.leaveTitle);
  await press(question, t.actions.cancel);
  await expect(group(page, t.plan.guests)).toContainText("1");
  await sheet(page).getByRole("link", { name: t.plan.viewRecipe }).click();
  await press(question, t.plan.leave);
  await expect(page.getByRole("heading", { level: 1, name: /Älplermagronen/ })).toBeVisible();
  await page.goBack();
  await expect(dish(page)).toBeVisible();
});

test("while it is saving, nothing can be changed or closed", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  const release = await holdAnswers(page);
  await press(sheet(page), t.actions.save);
  await expect(sheet(page).getByRole("button", { name: t.plan.pending })).toBeVisible();
  await sheet(page).getByRole("button", { name: t.plan.moreGuests }).press("Enter");
  await expect(group(page, t.plan.guests)).toContainText("1");
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page).toHaveURL(weekUrl);
  await expect(sheet(page)).toBeVisible();
  release();
  await isClosed(page);
  await expect(day(page, "Dienstag")).toContainText("1 Gast", { useInnerText: true });
  expect(await db`select guests from planned_meal`).toEqual([{ guests: 1 }]);
});

test("whatever marks or deletes a meal shows that it waits for the answer, and does nothing else meanwhile", async ({ page }) => {
  const plan = async (date: string) => {
    await db`truncate planned_meal cascade`;
    await cook({ date });
    await page.goto(`/?woche=${date === tuesday ? monday : lastMonday}`);
    await openDay(page, date);
    await dish(page, date === tuesday ? "Dienstag" : "Montag").click();
  };
  const dots = sheet(page).getByRole("button", { name: t.plan.menu });
  const skipped = sheet(page).getByRole("button", { name: t.week.skipped });
  const ways: [string, string, Locator, () => Promise<void>][] = [
    [tuesday, t.plan.pending, dots, () => choose(page, t.plan.mark.cooked)],
    [tuesday, t.plan.deleting, dots, async () => {
      await choose(page, t.plan.remove);
      await press(page.getByRole("alertdialog"), t.plan.remove);
    }],
    [lastMonday, t.plan.pending, skipped, () => skipped.click()],
  ];
  for (const [date, says, control, start] of ways) {
    await plan(date);
    await expect(control).toBeEnabled();
    const release = await holdAnswers(page);
    await start();
    await expect(control).toBeDisabled();
    await expect(control).toHaveCSS("opacity", "0.6");
    // The keyboard does not lose its place, and a screen reader hears it once.
    await expect(control).toBeFocused();
    await expect(sheet(page).getByRole("status").filter({ hasText: says })).toHaveCount(1);
    await control.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
    release();
    await isClosed(page);
    await page.unroute("**/*");
  }
});

test("the menu of a meal waits for whatever is on its way", async ({ page }) => {
  await cook();
  await cook({ date: lastMonday });
  const dots = sheet(page).getByRole("button", { name: t.plan.menu });
  const waits = async (start: () => Promise<void>) => {
    const release = await holdAnswers(page);
    await start();
    await expect(dots).toBeDisabled();
    await dots.press("Enter");
    await expect(page.getByRole("menu")).toHaveCount(0);
    release();
    await isClosed(page);
    await page.unroute("**/*");
  };
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await waits(() => press(sheet(page), t.actions.save));
  await page.goto(`/?woche=${lastMonday}`);
  await openDay(page, lastMonday);
  await dish(page, "Montag").click();
  await waits(() => press(sheet(page), t.week.skipped));
});

test("a failure is shown in the sheet that it belongs to", async ({ page }) => {
  const id = await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await cook({ id, version: 1, servingsToCook: 6 });
  const release = await holdAnswers(page);
  await press(sheet(page), t.actions.save);
  await page.keyboard.press("Escape");
  release();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealConflict);
  await page.keyboard.press("Escape");
  await isClosed(page);
});

test("somebody else's change leaves most of a small phone to the meal", async ({ page }) => {
  const id = await cook();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await cook({ id, version: 1, servingsToCook: 6 });
  await press(sheet(page), t.actions.save);
  // At the top of what scrolls, and right there, although somebody was further down.
  await expect(sheet(page).getByRole("alert")).toBeFocused();
  await expect(sheet(page).getByRole("alert")).toBeInViewport({ ratio: 1 });
  const footer = (await sheet(page).boundingBox())!.y + (await sheet(page).boundingBox())!.height - (await sheet(page).getByRole("button", { name: t.actions.save }).boundingBox())!.y;
  expect(footer).toBeLessThan(80);
});

test("loading what somebody else has made of it starts anew", async ({ page }) => {
  const id = await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  const later = addDays(tuesday, 7);
  await cook({ id, version: 1, date: later, servingsToCook: 6, recipe: "suppe" });
  await press(sheet(page), t.actions.save);
  // It is in another week now, so the name of the day alone would not say when.
  await expect(sheet(page).getByText(`${written(later)}, Abendessen`)).toBeVisible();
  await press(sheet(page), t.plan.loadStored);
  await expect(sheet(page)).toHaveAccessibleName(/Kürbissuppe/);
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  await expect(sheet(page).getByText(`${written(later)}, Abendessen`)).toBeVisible();
  await press(sheet(page), t.plan.planLeftover);
  await expect(sheet(page)).toHaveAccessibleName(/Kürbissuppe/);
});

test("a meal is only deleted as it was seen", async ({ page }) => {
  const id = await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await cook({ id, version: 1, recipe: "suppe" });
  await choose(page, t.plan.remove);
  await press(page.getByRole("alertdialog"), t.plan.remove);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealChanged);
  await expect(sheet(page).getByText(/Kürbissuppe.*Dienstag, Abendessen/)).toBeVisible();
  expect(await db`select version from planned_meal`).toEqual([{ version: 2 }]);
  await press(sheet(page), t.plan.loadStored);
  await choose(page, t.plan.remove);
  await expect(page.getByRole("alertdialog")).toHaveAccessibleName(/Kürbissuppe/);
  await press(page.getByRole("alertdialog"), t.plan.remove);
  await isClosed(page);
  expect(await db`select id from planned_meal`).toEqual([]);
  // The menu, the question and the sheet have all let go of the page.
  await addTo(page, "Dienstag").tap();
  await expect(sheet(page)).toBeVisible();
});

test("a meal is only marked as it was seen", async ({ page }) => {
  const id = await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await cook({ id, version: 1, recipe: "suppe" });
  await choose(page, t.plan.skip);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealChanged);
  await expect(sheet(page).getByText(/Kürbissuppe.*Dienstag, Abendessen/)).toBeVisible();
  // Saving does not replace it without a warning either.
  await press(sheet(page), t.actions.save);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealConflict);
  expect(await db`select status, version, guests from planned_meal`).toEqual([{ status: "planned", version: 2, guests: 0 }]);
  await press(sheet(page), t.plan.loadStored);
  await choose(page, t.plan.skip);
  await isClosed(page);
  expect(await db`select status, recipe_id from planned_meal`).toEqual([{ status: "skipped", recipe_id: recipes.suppe }]);
});

test("a meal that was deleted when somebody marks it comes back with the next save", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await db`delete from planned_meal`;
  await choose(page, t.plan.mark.cooked);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealGone);
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await expect(dish(page)).toBeVisible();
  expect(await db`select status from planned_meal`).toEqual([{ status: "planned" }]);
});

test("a meal that moves to another week can be followed there", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await choose(page, t.plan.changeWhen);
  await press(sheet(page), t.plan.laterDays);
  const later = addDays(wednesday, 7);
  await sheet(page).locator("label").filter({ has: page.getByRole("radio", { name: written(later) }) }).click();
  await expect(sheet(page).getByText(`${written(later)}, Abendessen`)).toBeVisible();
  await press(sheet(page), t.actions.save);
  const note = page.getByRole("status").filter({ hasText: written(later) });
  await expect(note).toBeVisible();
  await expect(dish(page)).toHaveCount(0);
  // The focus stays in the week that is there.
  await expect(addTo(page, "Dienstag")).toBeFocused();
  await note.getByRole("link", { name: t.plan.showWeek }).click();
  await openDay(page, addDays(wednesday, 7));
  await expect(dish(page, "Mittwoch")).toBeVisible();
  await expect(note).toHaveCount(0);
});

test("guests can come although the leftovers are planned already", async ({ page }) => {
  await planRest(await cook({ servingsToCook: 4 }));
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  const planned = sheet(page).getByText(fill(t.plan.remainsPlanned.other, { amount: "2" }));
  await expect(planned).toBeVisible();
  await press(sheet(page), t.plan.moreGuests);
  await expect(group(page, t.plan.cook)).toContainText("5");
  await expect(planned).toBeVisible();
  // Less than one serving for everybody and the leftovers is not on offer.
  await expect(sheet(page).getByRole("button", { name: t.plan.cookLess })).toBeDisabled();
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await openDay(page, wednesday);
  await dish(page, "Mittwoch").click();
  await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toHaveAccessibleDescription(/^1 Portion · /);
});

test("cooking more leaves the leftovers on other days as they are", async ({ page }) => {
  await planRest(await cook({ servingsToCook: 4 }));
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  for (let i = 0; i < 3; i++) await press(sheet(page), t.plan.cookMore);
  await expect(sheet(page).getByText(fill(t.plan.remains.other, { amount: "5" }))).toBeVisible();
  await expect(sheet(page).getByText(fill(t.plan.remainsPlanned.other, { amount: "2" }))).toBeVisible();
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await expect(dish(page)).toContainText("3 Portionen übrig");
  await openDay(page, wednesday);
  await dish(page, "Mittwoch").click();
  await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toHaveAccessibleDescription(/^1 Portion · /);
});

test("a dish is cooked, skipped and planned again", async ({ page }) => {
  await recordChange(kitchen.ctx, { reason: "check", foodId: await foodNamed("Teigwaren"), grams: 1000 });
  await planRest(await cook({ servingsToCook: 4 }));
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await choose(page, t.plan.mark.cooked);
  await isClosed(page);
  await expect(note(page, fill(t.plan.done.usedStock, { done: "Gekocht: Dienstag, Abendessen" }))).toBeVisible();
  await expect(dish(page)).toContainText(t.week.cooked);

  // Its leftovers cannot stay without it.
  await dish(page).click();
  await expect(sheet(page).getByText(`${t.week.cooked}. ${t.plan.settled.cooked}`)).toBeVisible();
  await choose(page, t.plan.skip);
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Mittwoch, Mittagessen");
  await press(question, t.actions.cancel);
  await expect(sheet(page).getByText(`${t.week.cooked}. ${t.plan.settled.cooked}`)).toBeVisible();
  await choose(page, t.plan.skip);
  await press(question, t.plan.skip);
  await isClosed(page);
  await expect(note(page, fill(t.plan.done.gaveBack, { done: "Ausgefallen: Dienstag, Abendessen" }))).toBeVisible();
  await expect(dish(page)).toContainText(t.week.skipped);
  await openDay(page, wednesday);
  await expect(dish(page, "Mittwoch")).toHaveCount(0);
  await openDay(page, tuesday);
  await expect(day(page, "Dienstag").getByRole("definition")).toHaveCount(0);

  await dish(page).click();
  await expect(sheet(page).getByText(`${t.week.skipped}. ${t.plan.settled.skipped}`)).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: t.plan.planLeftover })).toHaveCount(0);
  await choose(page, t.plan.mark.planned);
  await isClosed(page);
  // Nothing had come off the stock this time.
  await expect(note(page, "Eingeplant: Dienstag, Abendessen")).toHaveText("Eingeplant: Dienstag, Abendessen");
  await expect(dish(page)).not.toContainText(t.week.skipped);
  expect(await db`select status from planned_meal`).toEqual([{ status: "planned" }]);
});

test("marking a dish says nothing about the stock if nothing of it was there", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  for (const [status, says] of [[t.plan.mark.cooked, "Gekocht: Dienstag, Abendessen"], [t.plan.mark.planned, "Eingeplant: Dienstag, Abendessen"]] as const) {
    await dish(page).click();
    await choose(page, status);
    await expect(note(page, says)).toHaveText(says);
  }
});

test("the days that have a dinner already are marked", async ({ page }) => {
  await cook();
  await cook({ date: wednesday, recipe: "curry" });
  await cook({ date: monday, recipe: "curry", slot: "mittagessen" });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await choose(page, t.plan.changeWhen);
  const marked = sheet(page).getByRole("radio", { name: new RegExp(`, ${t.plan.planned}$`) });
  // Not the dish itself, which would leave its place.
  await expect(marked).toHaveCount(1);
  await expect(marked).toHaveAccessibleName(`${written(wednesday)}, ${t.plan.planned}`);
  await sheet(page).locator("label").filter({ has: page.getByRole("radio", { name: t.slots.mittagessen }) }).click();
  await expect(marked).toHaveAccessibleName(`${written(monday)}, ${t.plan.planned}`);
});

test("what is chosen can be told apart in forced colours", async ({ page }) => {
  await cook();
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  // There is no button below the meal yet, so there is no line that sets it apart.
  await expect(sheet(page).locator("form > :last-child")).toHaveCSS("border-top-width", "0px");
  await choose(page, t.plan.changeWhen);
  await expect(group(page, t.plan.slot)).toBeVisible();
  const colours = (tiles: Locator) => tiles.evaluateAll((all) => new Set(all.map((tile) => getComputedStyle(tile).backgroundColor)).size);
  for (const name of [t.plan.day, t.plan.slot]) expect(await colours(group(page, name).locator("label"))).toBe(2);
});

test("marking a meal keeps what was changed and not saved yet", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  const state = sheet(page).getByRole("status").filter({ hasText: `${t.week.cooked}.` });
  await expect(state).toHaveCount(0);
  await choose(page, t.plan.mark.cooked);
  await expect(state).toHaveText(`${t.week.cooked}. ${t.plan.settled.cooked} ${t.correction.recalculated}`);
  await expect(group(page, t.plan.guests)).toContainText("1");
  // From here on, the amount is a fact, and one guest less does not change it.
  await press(sheet(page), t.plan.fewerGuests);
  await expect(group(page, t.plan.cook)).toContainText("3");
  await press(sheet(page), t.plan.moreGuests);
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await expect(dish(page)).toContainText("1 Gast");
  await expect(dish(page)).toContainText(t.week.cooked);
});

for (const size of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
  test(`who ate changes nothing about what was cooked, and what saving does is said from the start at ${size.width} pixels`, async ({ page }) => {
    await page.setViewportSize(size);
    const id = await cook({ servingsToCook: 3 });
    await setMealStatus(kitchen.ctx, id, "cooked", { version: 1, removeLeftovers: false });
    // Since then, a serving of it has become more.
    const [{ before }] = (await db`select sum(grams)::float as before from stock_change where meal_id = ${id}`) as unknown as [{ before: number }];
    await db`update recipe_ingredient set quantity_min = quantity_min * 2, quantity_max = quantity_max * 2 where recipe_id = ${recipes.magronen}`;
    await page.goto(weekUrl);
    await openDay(page, tuesday);
    await dish(page).click();
    const kcalOfAnna = async () => {
      const text = await sheet(page).getByRole("checkbox", { name: "Anna" }).evaluate((box) => document.getElementById(box.getAttribute("aria-describedby")!)!.textContent);
      return Number(/([\d’]+) kcal/.exec(text!)![1]!.replace("’", ""));
    };
    const eaten = await kcalOfAnna();
    const effect = sheet(page).getByText(t.correction.recalculated);
    await expect(effect).toBeInViewport({ ratio: 1 });
    await sheet(page).getByRole("checkbox", { name: "Beat" }).uncheck();
    await expect(group(page, t.plan.cook)).toContainText("3");
    await expect(sheet(page).getByText(fill(t.plan.remains.other, { amount: "2" }))).toBeVisible();
    await expect(effect).toBeInViewport({ ratio: 1 });
    expect(await kcalOfAnna()).toBeGreaterThan(1.9 * eaten);
    await sheet(page).getByRole("checkbox", { name: "Beat" }).check();
    expect(await kcalOfAnna()).toBe(eaten);
    await sheet(page).getByRole("button", { name: t.plan.cookMore }).scrollIntoViewIfNeeded();
    await press(sheet(page), t.plan.cookMore);
    await expect(effect).toBeInViewport({ ratio: 1 });
    await expect(sheet(page).getByRole("button", { name: t.actions.save })).toBeInViewport({ ratio: 1 });
    await press(sheet(page), t.plan.cookLess);
    await db`update recipe_ingredient set quantity_min = quantity_min / 2, quantity_max = quantity_max / 2 where recipe_id = ${recipes.magronen}`;
    await sheet(page).getByRole("checkbox", { name: "Beat" }).uncheck();
    await press(sheet(page), t.actions.save);
    await isClosed(page);
    await expect(dish(page)).toContainText("2 Portionen übrig");
    expect(await db`select servings_to_cook::float as cooked from planned_meal`).toEqual([{ cooked: 3 }]);
    expect(await db`select sum(grams)::float as before from stock_change where meal_id = ${id} and voided_at is null`).toEqual([{ before }]);
  });
}

test("a cooked meal that only moves keeps its values, and says what would change them", async ({ page }) => {
  const id = await cook({ servingsToCook: 3 });
  await setMealStatus(kitchen.ctx, id, "cooked", { version: 1, removeLeftovers: false });
  const facts = async () => (await db`select snapshot from planned_meal`)[0]!.snapshot;
  const before = await facts();
  expect(before).not.toBeNull();
  await db`update recipe_ingredient set quantity_min = quantity_min * 2, quantity_max = quantity_max * 2 where recipe_id = ${recipes.magronen}`;
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  // Not that saving does it, whatever has changed.
  await expect(sheet(page).getByText(/^Gekocht\. .*Änderst du das Gericht, die Portionen oder wer mitisst, wird .* neu gerechnet\.$/)).toBeVisible();
  await choose(page, t.plan.changeWhen);
  await sheet(page).locator("label").filter({ has: page.getByRole("radio", { name: t.slots.mittagessen }) }).click();
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  expect(await db`select slot, status from planned_meal`).toEqual([{ slot: "mittagessen", status: "cooked" }]);
  expect(await facts()).toEqual(before);

  // Without servings, nothing of it can be changed.
  await db`update recipe set servings = null where id = ${recipes.magronen}`;
  await page.reload();
  await openDay(page, tuesday);
  await dish(page).click();
  await expect(sheet(page).getByText(t.plan.servingsGone)).toBeVisible();
  await expect(sheet(page).getByRole("status").filter({ hasText: `${t.week.cooked}.` })).toBeVisible();
  await expect(sheet(page).getByText(/neu gerechnet/)).toHaveCount(0);
});

test("a skipped leftover can be planned again, and by whoever is first", async ({ page }) => {
  const rest = await planRest(await cook({ servingsToCook: 4 }));
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await openDay(page, wednesday);
  await dish(page, "Mittwoch").click();
  await choose(page, t.plan.skip);
  await isClosed(page);
  await openDay(page, tuesday);
  await expect(dish(page)).toContainText("2 Portionen übrig");
  await openDay(page, addDays(monday, 3));
  await addTo(page, "Donnerstag").click();
  await expect(sheet(page).getByRole("heading", { name: t.plan.leftovers })).toBeVisible();
  await press(sheet(page), /Älplermagronen.*Dienstag/);
  await press(sheet(page), t.plan.submit);
  await isClosed(page);
  // Now it is gone.
  await openDay(page, wednesday);
  await dish(page, "Mittwoch").click();
  // Changing something in it plans it again as well, and says so before.
  await expect(sheet(page).getByText(`${t.plan.settled.skipped} ${t.correction.countsAgain}`)).toBeVisible();
  await choose(page, t.plan.mark.eaten);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.notEnoughLeft);
  await press(sheet(page), fill(t.plan.less, { name: "Anna" }));
  await press(sheet(page), t.actions.save);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.notEnoughLeft);
  expect(await db`select status from planned_meal where id = ${rest}`).toEqual([{ status: "skipped" }]);
});

test("a past meal can be corrected, also with somebody who has left", async ({ page }) => {
  await cook({ date: lastMonday, eaters: [kitchen.anna, kitchen.mia] });
  await db`update person set removed_at = now() where id = ${kitchen.mia}`;
  await page.goto(`/?woche=${lastMonday}`);
  await openDay(page, lastMonday);
  const past = dish(page, "Montag");
  // That it was cooked goes without saying.
  await expect(past).not.toContainText(t.week.cooked);
  await expect(past).toContainText("Mia (nicht mehr im Haushalt)");
  await past.click();
  await expect(group(page, t.plan.status).getByRole("button")).toHaveText([t.week.cooked, t.week.skipped]);
  await expect(group(page, t.plan.whoAte)).toBeVisible();
  await expect(group(page, t.plan.cooked)).toContainText("2");
  await expect(sheet(page).getByRole("checkbox", { name: /Mia/ })).toBeChecked();
  await sheet(page).getByRole("checkbox", { name: "Beat" }).check();
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await expect(past).toContainText("Beat");

  // From today on, only those eat who are still there.
  await past.click();
  await choose(page, t.plan.changeWhen);
  await press(sheet(page), t.plan.laterDays);
  await press(sheet(page), t.plan.laterDays);
  await sheet(page).locator("label").filter({ has: page.getByRole("radio", { name: written(monday) }) }).click();
  await expect(sheet(page).getByRole("checkbox", { name: /Mia/ })).toHaveCount(0);
  await expect(group(page, t.plan.who)).toBeVisible();
  await expect(sheet(page).getByText(`${t.correction.plannedAgain} ${t.correction.givesBack}`)).toBeVisible();
  await expect(sheet(page).getByText(t.plan.settled.cooked)).toHaveCount(0);
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await page.goto(weekUrl);
  await openDay(page, monday);
  await expect(past).toContainText("alle");
});

test("deleting a cooked meal says that its food stays off the stock", async ({ page }) => {
  await cook({ date: lastMonday });
  await page.goto(`/?woche=${lastMonday}`);
  await openDay(page, lastMonday);
  await dish(page, "Montag").click();
  await choose(page, t.plan.remove);
  await expect(page.getByRole("alertdialog")).toContainText(t.plan.removeCooked);
});

test("somebody who was removed meanwhile does not eat any more", async ({ page }) => {
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await addTo(page, "Dienstag").click();
  await press(sheet(page), /Älplermagronen/);
  await db`update person set removed_at = now() where id = ${kitchen.mia}`;
  await press(sheet(page), t.plan.submit);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.eaterGone);
  await expect(sheet(page).getByRole("checkbox", { name: "Mia" })).toHaveCount(0);
  await expect(group(page, t.plan.cook)).toContainText("2");
  await press(sheet(page), t.plan.submit);
  await isClosed(page);
  await expect(dish(page)).toContainText("alle");
});

test("a leftover whose dish is gone says so", async ({ page }) => {
  await cook({ servingsToCook: 4 });
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.planLeftover);
  await db`delete from planned_meal`;
  await press(sheet(page), t.plan.submit);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.dishGone);
});

test("more for one says whether it is less for the others, and what it has become", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await expect(sheet(page).getByText(t.plan.fromOthers)).toBeVisible();
  await press(sheet(page), fill(t.plan.moreFromOthers, { name: "Anna" }));
  await expect(sheet(page).getByRole("status").filter({ hasText: "Anna: 1.25 Portionen" })).toBeAttached();
  await press(sheet(page), t.plan.cookMore);
  await expect(sheet(page).getByText(t.plan.fromOthers)).toHaveCount(0);
  await expect(sheet(page).getByRole("button", { name: fill(t.plan.more, { name: "Anna" }), exact: true })).toBeVisible();
});

test("the sheet names guessed ingredients like the week", async ({ page }) => {
  await cook();
  await db`update recipe_ingredient set uncertain = true where recipe_id = ${recipes.magronen} and food_id is not null`;
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await expect(sheet(page).getByText(/nur vermutet/)).toBeVisible();
});

test("above the keyboard of a phone, at least two results can be read while somebody types", async ({ page }) => {
  await cook({ servingsToCook: 4 });
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto(weekUrl);
  await addTo(page, "Mittwoch").click();
  const rows = sheet(page).getByRole("listitem");
  await sheet(page).getByRole("searchbox").tap();
  for (const typed of ["", "mit"]) {
    await sheet(page).getByRole("searchbox").fill(typed);
    // The one that is left over is the first of them, below a heading of its own.
    await expect(rows.first()).toContainText("Dienstag");
    await expect(sheet(page).getByRole("listitem").filter({ hasText: "Käseschnitten" })).toHaveCount(typed ? 0 : 1);
    for (const row of [rows.first(), rows.nth(1)]) await expect(row).toBeInViewport({ ratio: 1 });
  }
  await expect(sheet(page).getByText(written(wednesday))).toBeInViewport({ ratio: 1 });
});

test("a food starts with the search field, and what cannot be saved shows no energy", async ({ page }) => {
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await addTo(page, "Dienstag").click();
  await press(sheet(page), t.plan.food);
  await expect(sheet(page).getByRole("combobox")).toBeFocused();
  await sheet(page).getByRole("combobox").fill("banane");
  await sheet(page).getByRole("option", { name: "Banane" }).first().click();
  const grams = sheet(page).getByLabel(fill(t.plan.gramsFor, { name: "Anna" }));
  await grams.fill("100");
  await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toHaveAccessibleDescription(/\d+ kcal/);
  await grams.fill("1e3");
  await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toHaveAccessibleDescription("");
});

test("the grams of a food can be typed as in the stock", async ({ page }) => {
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await addTo(page, "Dienstag").click();
  await press(sheet(page), t.plan.food);
  await sheet(page).getByRole("combobox").fill("banane");
  await sheet(page).getByRole("option", { name: "Banane" }).first().click();
  await sheet(page).getByLabel(fill(t.plan.gramsFor, { name: "Anna" })).fill("1.500 kg");
  await press(sheet(page), t.plan.submit);
  await isClosed(page);
  expect(await db`select grams from meal_share where person_id = ${kitchen.anna}`).toEqual([{ grams: 1500 }]);
});

test("whoever is signed out meanwhile comes to the login", async ({ page }) => {
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await db`delete from session`;
  await addTo(page, "Dienstag").click();
  await expect(page).toHaveURL("/login");
});

test("whoever is signed out while planning can sign in beside it, and goes on", async ({ page, context }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await db`delete from session`;
  await press(sheet(page), t.actions.save);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.signedOut);
  const opening = context.waitForEvent("page");
  await sheet(page).getByRole("link", { name: t.login.newTab }).click();
  const beside = await opening;
  await signIn({ page: beside, t });
  await expect(beside).toHaveURL("/");
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await expect(dish(page)).toContainText("1 Gast");
});

test("without a connection, nothing that was changed is lost", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await press(sheet(page), t.actions.save);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await expect(group(page, t.plan.guests)).toContainText("1");
  await page.unroute("**/*");
  await press(sheet(page), t.actions.save);
  await isClosed(page);
  await expect(dish(page)).toContainText("1 Gast");
});

test("an answer that never comes keeps nobody waiting, and a new meal is there once", async ({ page }) => {
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await addTo(page, "Dienstag").click();
  await press(sheet(page), /Älplermagronen/);
  await press(sheet(page), t.plan.moreGuests);
  // The server gets it, but nobody hears of that.
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
  });
  await press(sheet(page), t.plan.submit);
  await expect(sheet(page).getByRole("button", { name: t.plan.pending })).toBeVisible();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed, { timeout: 15_000 });
  expect(await db`select guests, version from planned_meal`).toEqual([{ guests: 1, version: 1 }]);
  await expect(group(page, t.plan.guests)).toContainText("1");
  await page.unroute("**/*");
  await press(sheet(page), t.plan.moreGuests);
  await press(sheet(page), t.plan.submit);
  await isClosed(page);
  await expect(dish(page)).toContainText("2 Gäste");
  expect(await db`select guests, version from planned_meal`).toEqual([{ guests: 2, version: 2 }]);
});

test("after an answer that never came, what was changed stays, also without a connection or a session", async ({ page, context }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  await press(sheet(page), t.plan.moreGuests);
  const isKept = async (error: string) => {
    await expect(sheet(page).getByRole("alert")).toHaveText(error, { timeout: 15_000 });
    await expect(group(page, t.plan.guests)).toContainText("1");
  };
  // The first one hangs, and while somebody waits, the connection breaks.
  await page.route("**/*", (route) => (route.request().method() === "POST" ? undefined : route.fallback()));
  await press(sheet(page), t.actions.save);
  await context.setOffline(true);
  await isKept(t.errors.unconfirmed);
  await page.unroute("**/*");
  await press(sheet(page), t.actions.save);
  await isKept(t.errors.unconfirmed);

  await context.setOffline(false);
  await page.route("**/*", (route) => (route.request().method() === "POST" ? undefined : route.fallback()));
  await press(sheet(page), t.actions.save);
  await expect(sheet(page).getByRole("button", { name: t.plan.pending })).toBeVisible();
  await db`delete from session`;
  await context.clearCookies({ name: /access_token/ });
  const asked = page.waitForResponse("**/api/session", { timeout: 15_000 });
  await isKept(t.errors.unconfirmed);
  expect((await asked).status()).toBe(401);
  await page.unroute("**/*");
  await press(sheet(page), t.actions.save);
  await isKept(t.errors.signedOut);
});

test("after a save whose answer was lost, what is there now can be saved as well, until it is certain", async ({ page }) => {
  await cook();
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await dish(page).click();
  const save = sheet(page).getByRole("button", { name: t.actions.save });
  // The server gets it, but nobody hears of that.
  const loseAnswer = () => page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort("connectionreset");
  });
  const guests = async () => (await db`select guests from planned_meal`)[0]!.guests;
  await press(sheet(page), t.plan.moreGuests);
  await loseAnswer();
  await save.click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await page.unroute("**/*");
  expect(await guests()).toBe(1);
  // It looks as before, but the server has a guest.
  await press(sheet(page), t.plan.fewerGuests);
  await expect(save).toBeVisible();
  await save.click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.mealConflict);
  await save.click();
  await isClosed(page);
  expect(await guests()).toBe(0);

  await dish(page).click();
  await expect(save).toHaveCount(0);
  await press(sheet(page), t.plan.moreGuests);
  await loseAnswer();
  await save.click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await page.unroute("**/*");
  await press(sheet(page), t.plan.fewerGuests);
  await save.click();
  await press(sheet(page), t.plan.loadStored);
  await expect(group(page, t.plan.guests)).toContainText("1");
  await expect(save).toHaveCount(0);
});

test("after an answer that never came, the sheet can be closed", async ({ page }) => {
  await cook();
  await comeFromRecipes(page);
  await dish(page).click();
  await page.route("**/*", (route) => (route.request().method() === "POST" ? undefined : route.fallback()));
  await choose(page, t.plan.mark.cooked);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed, { timeout: 15_000 });
  await page.goBack();
  await isClosed(page);
  await expect(page).toHaveURL(weekUrl);
  await page.unroute("**/*");
  await dish(page).click();
  await choose(page, t.plan.mark.cooked);
  await isClosed(page);
  await expect(dish(page)).toContainText(t.week.cooked);
});

test("a search that the database would refuse is refused before", async ({ page }) => {
  const search = (text: string) => page.request.get(`/plan/auswahl?tag=${tuesday}&suche=${text}`);
  expect((await search("suppe")).status()).toBe(200);
  expect((await search("%00")).status()).toBe(400);
  // A page has nobody to refuse it to, so it shows everything.
  await page.goto("/rezepte?suche=%00");
  await expect(page.getByRole("link", { name: /Älplermagronen/ })).toBeVisible();
});

test("nothing can be planned more than a year away", async ({ page }) => {
  await page.goto(`/?woche=${addDays(monday, 400)}`);
  await expect(page.getByText(t.week.tooFarText)).toBeVisible();
  await expect(page.getByRole("region").getByRole("button")).toHaveCount(0);
  const last = addDays(todayInZurich(), 366);
  await page.goto(`/?woche=${last}`);
  await expect(addTo(page, written(last).split(",")[0]!)).toBeVisible();
});

test("the sheet stays open when another week comes into view behind it", async ({ page }) => {
  await page.goto(weekUrl);
  await openDay(page, tuesday);
  await addTo(page, "Dienstag").click();
  await press(sheet(page), t.plan.note);
  await sheet(page).getByLabel(t.plan.noteText).fill("Fondue bei Oma");
  // As at midnight from Sunday to Monday.
  const url = `/?woche=${lastMonday}`;
  await page.evaluate((to) => (window as unknown as { next: { router: { replace: (url: string) => void } } }).next.router.replace(to), url);
  await expect(page).toHaveURL(url);
  await expect(sheet(page).getByLabel(t.plan.noteText)).toHaveValue("Fondue bei Oma");
});
