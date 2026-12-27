import { expect, type Locator, type Page, test } from "@playwright/test";
import { dayName } from "@/app/(app)/plan/week-data";
import { addDays, dateOf, mondayOf, todayInZurich } from "@/domain/dates";
import { fill, formatDate, plural } from "@/i18n/format";
import { messages } from "@/messages";
import { setMealStatus } from "@/server/meal-status";
import { createRecipe } from "@/server/recipes";
import { withoutIds } from "../without-ids";
import { createDal, DAL_STEPS, lookAtIt, planDinner } from "./lentil-dal";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { lookThrough } from "./views";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const today = todayInZurich();
const count = DAL_STEPS.length;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let dal: string;
let meal: string;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  // A portion each, as long as nobody has a goal.
  await db`update person set goals_visible = true`;
  dal = await createDal(kitchen.ctx);
  meal = await planDinner(kitchen.ctx, { date: today, recipeId: dal, eaters: [kitchen.anna, kitchen.beat], guests: 2, servingsToCook: 6 });
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const sheet = (page: Page) => page.getByRole("dialog");
const next = (page: Page) => page.getByRole("button", { name: t.cooking.next, exact: true });
const back = (page: Page) => page.getByRole("button", { name: t.cooking.back, exact: true });
const step = (number: number) => fill(t.cooking.step, { number, count });
const isAt = (page: Page, name: string) => expect(page.getByRole("heading", { level: 2, name })).toBeAttached();
const jump = async (page: Page, name: string | RegExp) => {
  await page.getByRole("button", { name: t.cooking.steps }).click();
  await sheet(page).getByRole("button", { name }).click();
  await expect(sheet(page)).toHaveCount(0);
};
/** Turns the page right after it was opened. It shows its step a moment before it listens to keys and fingers. */
const turnFirst = (page: Page, turn: () => Promise<void>, from: string, to: string) =>
  expect(async () => {
    if (await page.getByRole("heading", { level: 2, name: from }).count()) await turn();
    await expect(page.getByRole("heading", { level: 2, name: to })).toBeAttached({ timeout: 1000 });
  }).toPass();
const plate = (page: Page, name: string) => page.getByRole("main").getByRole("listitem").filter({ hasText: name });
const cooked = (page: Page) => page.getByRole("navigation").getByRole("button", { name: t.week.cooked, exact: true });
const statusOf = async (id: string) => (await db`select status from planned_meal where id = ${id}`)[0]!.status;

test("the tab of the browser names what is being cooked", async ({ page }) => {
  for (const path of [`/plan/${meal}/kochen`, `/rezepte/${dal}/kochen`]) {
    await page.goto(path);
    await expect(page).toHaveTitle("Rote-Linsen-Dal mit Spinat kochen – Tellerwoche");
  }
});

test("from the week through every step to a cooked meal", async ({ page }) => {
  await page.getByRole("link", { name: fill(t.cooking.of, { title: "Rote-Linsen-Dal mit Spinat" }) }).click();
  await expect(page).toHaveURL(`/plan/${meal}/kochen`);
  await isAt(page, t.recipe.ingredients);
  await expect(page.getByText(plural(t.cooking.forServings, 6, "de-CH"))).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByText("480 g Rote Linsen")).toBeVisible();
  await expect(main.getByText(/^6 dl Kokosmilch/)).toBeVisible();
  // Nobody has confirmed that it is spinach, but how much it is stands there.
  await expect(main.getByText("450 g Spinat oder Mangold")).toBeVisible();
  await expect(main.getByText("3 Zwiebeln (300 g)")).toBeVisible();
  // The wording stands there only if it says more.
  await expect(main.getByText(fill(t.cooking.inRecipe, { line: "2 Zwiebeln, fein gehackt" }))).toBeVisible();
  await expect(main.getByText(fill(t.cooking.inRecipe, { line: "300 g Spinat oder Mangold" }))).toHaveCount(0);
  await expect(main.getByText("3 TL Garam Masala nach Grossmutters Art")).toBeVisible();
  await main.getByRole("checkbox", { name: /Linsen/ }).check();

  for (const [index, text] of DAL_STEPS.entries()) {
    await next(page).click();
    await isAt(page, step(index + 1));
    await expect(main.getByText(text)).toBeVisible();
    // Only one step speaks of an amount.
    await expect(main.getByText(plural(t.cooking.amountsInText, 4, "de-CH"))).toHaveCount(index === 2 ? 1 : 0);
    // Read out with its text, as the focus stays on the button.
    await expect(main.locator("[aria-live=polite]")).toContainText(step(index + 1));
    if (index === 2) {
      // Whoever follows the text needs to know before.
      const [hint, words] = [main.getByText(plural(t.cooking.amountsInText, 4, "de-CH")), main.getByText(text)];
      expect((await hint.boundingBox())!.y).toBeLessThan((await words.boundingBox())!.y);
    }
  }
  await page.getByRole("navigation").getByRole("button", { name: t.recipe.ingredients }).click();
  await expect(sheet(page).getByRole("checkbox", { name: /Linsen/ })).toBeChecked();
  await sheet(page).getByRole("button", { name: t.actions.close }).click();
  await page.getByRole("button", { name: t.cooking.dishUp }).click();
  await isAt(page, t.cooking.dishUp);
  await expect(plate(page, "Anna")).toContainText("1 Portion");
  await expect(main.getByText(t.slots.abendessen)).toBeVisible();

  await page.getByLabel(t.cooking.weight).fill("2350");
  await page.getByLabel(t.cooking.pot).fill("850");
  await expect(page.getByRole("status").getByText("Ohne Topf: 1’500 g")).toBeVisible();
  for (const [name, weight] of [["Anna", "250 g"], ["Beat", "250 g"], ["2 Gäste", "500 g"], [t.cooking.leftOver, "500 g"]] as const) {
    await expect(plate(page, name)).toContainText(weight);
  }
  await expect(plate(page, "2 Gäste")).toContainText("250 g pro Gast");

  await expect(cooked(page)).toBeInViewport({ ratio: 1 });
  await lookAtIt(page);
  await cooked(page).click();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
  expect(await statusOf(meal)).toBe("cooked");
  // The plates are filled only now.
  await expect(plate(page, "Anna")).toContainText("250 g");
  await expect(page.getByRole("button", { name: t.week.cooked })).toHaveCount(0);
  await lookAtIt(page);
  await page.getByRole("link", { name: t.cooking.done }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByText(t.week.cooked).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /kochen$/ })).toHaveCount(0);
});

test("whoever taps in a hurry does not mark the meal as cooked, nor leave right after", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=${count}`);
  await isAt(page, step(count));
  const right = (await page.getByRole("button", { name: t.cooking.dishUp }).boundingBox())!;
  const tap = () => page.touchscreen.tap(right.x + right.width / 2, right.y + right.height / 2);
  // More taps than it takes, each soon after the one before.
  for (let i = 0; i < 6; i++) {
    await tap();
    await page.waitForTimeout(150);
  }
  await isAt(page, t.cooking.dishUp);
  expect(await statusOf(meal)).toBe("planned");
  // The focus is where the page starts, so that neither the enter key nor a screen reader goes on with the button.
  await expect(page.getByRole("heading", { level: 2 })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowRight");
  await lookAtIt(page);
  expect(await statusOf(meal)).toBe("planned");
  await tap();
  await expect(page.getByRole("link", { name: t.cooking.done })).toBeVisible();
  await tap();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeFocused();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/anrichten$/);
  expect(await statusOf(meal)).toBe("cooked");
  await lookAtIt(page);
  await tap();
  await expect(page).toHaveURL("/");
});

test("from the sheet of a meal, which asks before it drops changes", async ({ page }) => {
  await page.getByRole("button", { name: /Rote-Linsen-Dal/ }).click();
  await sheet(page).getByRole("button", { name: t.plan.moreGuests }).click();
  await sheet(page).getByRole("link", { name: t.cooking.title }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.cooking.leavePlan }).click();
  await expect(page).toHaveURL(`/plan/${meal}/kochen`);
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(sheet(page)).toHaveCount(0);
  await page.getByRole("button", { name: /Rote-Linsen-Dal/ }).click();
  await sheet(page).getByRole("link", { name: t.cooking.title }).click();
  await expect(page).toHaveURL(`/plan/${meal}/kochen`);
});

test("from a recipe that is planned for today to that meal, and back to the recipe", async ({ page }) => {
  // Also planned for a day before and for a later one, which are not what is cooked now.
  for (const days of [-1, 2]) await planDinner(kitchen.ctx, { date: addDays(today, days), recipeId: dal, eaters: [kitchen.anna] });
  const open = async () => {
    await page.getByRole("link", { name: t.cooking.title, exact: true }).click();
    await expect(page).toHaveURL(`/plan/${meal}/kochen`);
    await isAt(page, t.recipe.ingredients);
  };
  await page.goto("/rezepte");
  await page.getByRole("link", { name: /Rote-Linsen-Dal/ }).click();
  await open();
  // As many as are planned, and not as many as the recipe is for.
  await expect(page.getByRole("main").getByText("480 g Rote Linsen")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`/rezepte/${dal}`);
  await open();
  await jump(page, t.cooking.dishUp);
  // A phone can drop the page while it is in the background.
  await page.reload();
  await cooked(page).click();
  await expect(cooked(page)).toHaveCount(0);
  expect(await statusOf(meal)).toBe("cooked");
  await page.getByRole("link", { name: t.cooking.leave }).click();
  await expect(page).toHaveURL(`/rezepte/${dal}`);
  // Now the later meal is the next one, and cooking the recipe has nothing to do with the plan any more.
  await expect(page.getByRole("link", { name: t.cooking.title, exact: true })).toHaveAttribute("href", `/rezepte/${dal}/kochen`);
  await page.goBack();
  await expect(page).toHaveURL("/rezepte");
});

test("from a recipe that is planned for later, for as many servings as somebody likes", async ({ page }) => {
  await db`update planned_meal set date = ${addDays(today, 1)} where id = ${meal}`;
  await page.goto("/rezepte");
  await page.getByRole("link", { name: /Rote-Linsen-Dal/ }).click();
  await page.getByRole("link", { name: t.cooking.title, exact: true }).click();
  await expect(page).toHaveURL(`/rezepte/${dal}/kochen`);
  const main = page.getByRole("main");
  await expect(main.getByText("320 g rote Linsen, gut gespült")).toBeVisible();
  await main.getByRole("button", { name: t.plan.cookMore }).click();
  await main.getByRole("button", { name: t.plan.cookMore }).click();
  await expect(main.getByText("480 g Rote Linsen")).toBeVisible();
  await jump(page, new RegExp(DAL_STEPS[4]!));
  await expect(page).toHaveURL(`/rezepte/${dal}/kochen?schritt=5&portionen=6`);
  // A phone can drop the page while it is in the background.
  await page.reload();
  await isAt(page, step(5));
  await page.getByRole("button", { name: t.cooking.dishUp }).click();
  await page.getByLabel(t.cooking.weight).fill("1000");
  await expect(plate(page, t.nutrition.perServing)).toContainText("etwa 167 g");
  await expect(page.getByRole("button", { name: t.week.cooked })).toHaveCount(0);
  await lookAtIt(page);
  await page.getByRole("navigation").getByRole("link", { name: t.cooking.done }).click();
  await expect(page).toHaveURL(`/rezepte/${dal}`);
  // Cooking is over, so the back button does not lead to the same page once more.
  await page.goBack();
  await expect(page).toHaveURL("/rezepte");
});

test("without steps there are only the ingredients and the plates", async ({ page }) => {
  const plain = await createDal(kitchen.ctx, { title: "Dal nach Gefühl", steps: [] });
  await page.goto(`/rezepte/${plain}/kochen`);
  await isAt(page, t.recipe.ingredients);
  await expect(page.getByRole("button", { name: t.cooking.steps })).toHaveCount(0);
  await page.getByRole("button", { name: t.cooking.dishUp }).click();
  await isAt(page, t.cooking.dishUp);
  await back(page).click();
  await isAt(page, t.recipe.ingredients);
});

test("a recipe that does not say for how many it is has nothing to divide", async ({ page }) => {
  const open = await createDal(kitchen.ctx, { title: "Dal für alle", servings: null });
  await page.goto(`/rezepte/${open}/kochen`);
  await expect(page.getByText(t.cooking.noServings)).toBeVisible();
  await expect(page.getByRole("button", { name: t.plan.cookMore })).toHaveCount(0);
  await jump(page, t.cooking.dishUp);
  await expect(page.getByRole("link", { name: t.plan.enterServings })).toHaveAttribute("href", `/rezepte/${open}/pruefen`);
  // There is nothing to cook of an empty one.
  const empty = await createRecipe(kitchen.ctx, { title: "Leer", servings: 2, servingsText: null, steps: [], sourceUrl: null, imageId: null }, []);
  await page.goto(`/rezepte/${empty}`);
  await expect(page.getByRole("link", { name: t.actions.edit, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: t.cooking.title, exact: true })).toHaveCount(0);
});

test("somebody else has changed the meal meanwhile", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await expect(plate(page, "Anna")).toContainText("200 g");
  await planDinner(kitchen.ctx, { id: meal, version: 1, date: today, recipeId: dal, eaters: [kitchen.anna, kitchen.beat], servingsToCook: 2 });
  await cooked(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.cooking.changed);
  expect(await statusOf(meal)).toBe("planned");
  await expect(plate(page, "Anna")).toContainText("600 g");
  await expect(page.getByLabel(t.cooking.weight)).toHaveValue("1200");
  await lookAtIt(page);
  await cooked(page).click();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
  expect(await statusOf(meal)).toBe("cooked");
});

const dayText = (day: string) => formatDate(dateOf(day), "de-CH", { weekday: "long", day: "numeric", month: "long" });

test("a meal that was moved is not marked without a word", async ({ page }) => {
  const later = addDays(today, 3);
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  const main = page.getByRole("main");
  const otherDay = main.getByText(fill(t.cooking.otherDay, { day: dayText(later) }));
  await expect(main.getByText(t.slots.abendessen)).toContainText(new RegExp(dayName(today, { locale: "de-CH" }), "i"));
  await expect(otherDay).toHaveCount(0);
  await planDinner(kitchen.ctx, { id: meal, version: 1, date: later, recipeId: dal, eaters: [kitchen.anna, kitchen.beat] });
  await cooked(page).click();
  await expect(main.getByRole("alert")).toHaveText(t.cooking.changed);
  await expect(main.getByText(t.slots.abendessen)).toContainText(new RegExp(dayName(later, { locale: "de-CH" }), "i"));
  await expect(otherDay).toBeVisible();
  await expect(page.getByRole("button", { name: t.week.cooked, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.cooking.markAnyway })).toHaveAccessibleDescription(fill(t.cooking.otherDay, { day: dayText(later) }));
  expect(await statusOf(meal)).toBe("planned");
  await lookAtIt(page);
  await page.getByRole("button", { name: t.cooking.markAnyway }).click();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
  expect(await statusOf(meal)).toBe("cooked");
});

test("nor is one that was skipped", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await expect(page.getByLabel(t.cooking.weight)).toBeVisible();
  await setMealStatus(kitchen.ctx, meal, "skipped", { version: 1, removeLeftovers: false });
  await cooked(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.cooking.changed);
  await expect(page.getByText(t.cooking.skipped)).toBeVisible();
  expect(await statusOf(meal)).toBe("skipped");
  await lookAtIt(page);
  await page.getByRole("button", { name: t.cooking.markAnyway }).click();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
  expect(await statusOf(meal)).toBe("cooked");
  // Whoever only opens the page starts at its top.
  await page.reload();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
  await lookAtIt(page);
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).not.toBeFocused();
});

/** Another app was in front for two minutes. */
async function comeBack(page: Page) {
  await page.clock.fastForward("02:00");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

test("whoever comes back sees what has changed, at the same place", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/plan/${meal}/kochen`);
  await page.getByRole("checkbox", { name: /Linsen/ }).check();
  await jump(page, t.cooking.dishUp);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await expect(plate(page, "Anna")).toContainText("200 g");
  await planDinner(kitchen.ctx, { id: meal, version: 1, date: today, recipeId: dal, eaters: [kitchen.anna, kitchen.beat], servingsToCook: 2 });
  // One step more, which is the last one now.
  await db`update recipe set steps = array_append(steps, ${"Mit Koriander bestreuen."}) where id = ${dal}`;
  await comeBack(page);
  await expect(plate(page, "Anna")).toContainText("600 g");
  await isAt(page, t.cooking.dishUp);
  await expect(page.getByLabel(t.cooking.weight)).toHaveValue("1200");
  await back(page).click();
  await expect(page.getByText("Mit Koriander bestreuen.")).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: t.recipe.ingredients }).click();
  await expect(sheet(page).getByRole("checkbox", { name: /Linsen/ })).toBeChecked();
});

test("coming back takes nothing away when the meal is gone, or the connection", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await page.context().setOffline(true);
  await comeBack(page);
  await expect(plate(page, "Anna")).toContainText("200 g");
  await expect(page.getByRole("button", { name: t.week.cooked })).toBeVisible();
  await page.context().setOffline(false);
  await db`delete from planned_meal where id = ${meal}`;
  await cooked(page).focus();
  await comeBack(page);
  // The button is gone, so the focus goes to what says why.
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.cooking.gone);
  await expect(page.getByRole("main").getByRole("alert")).toBeFocused();
  await expect(plate(page, "Anna")).toContainText("200 g");
  await expect(page.getByRole("button", { name: t.week.cooked })).toHaveCount(0);
});

test("coming back signed out takes nothing away either", async ({ page }) => {
  await page.clock.install();
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await db`delete from session`;
  await comeBack(page);
  await page.waitForTimeout(1000);
  await expect(page.getByLabel(t.cooking.weight)).toHaveValue("1200");
  await cooked(page).click();
  await expect(page).toHaveURL("/login");
});

test("a meal that is gone can still be dished up", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await expect(plate(page, "Anna")).toContainText("200 g");
  await db`delete from planned_meal where id = ${meal}`;
  await cooked(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.cooking.gone);
  await expect(plate(page, "Anna")).toContainText("200 g");
  await lookAtIt(page);
  await page.getByRole("link", { name: t.cooking.done }).click();
  await expect(page).toHaveURL("/");
});

const LEAVE = {
  "the cross": (page: Page) => page.getByRole("link", { name: t.cooking.leave }).click(),
  "the back button": (page: Page) => page.goBack(),
};
for (const [name, leave] of Object.entries(LEAVE)) {
  test(`${name} leads to the week as it is now`, async ({ page }) => {
    await page.getByRole("link", { name: /kochen$/ }).click();
    await isAt(page, t.recipe.ingredients);
    const soup = await createDal(kitchen.ctx, { title: "Linsensuppe" });
    await planDinner(kitchen.ctx, { date: today, recipeId: soup, eaters: [kitchen.anna] });
    await leave(page);
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("button", { name: /Linsensuppe/ })).toBeVisible();
  });
}

test("a meal that is gone does not stand in the week any more", async ({ page }) => {
  await page.getByRole("link", { name: /kochen$/ }).click();
  await isAt(page, t.recipe.ingredients);
  await db`delete from planned_meal where id = ${meal}`;
  await jump(page, t.cooking.dishUp);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.cooking.gone);
  await lookAtIt(page);
  await page.getByRole("link", { name: t.cooking.done }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: /Rote-Linsen-Dal/ })).toHaveCount(0);
});

test("without a connection, leaving still leads to the week", async ({ page }) => {
  await page.getByRole("link", { name: /kochen$/ }).click();
  await isAt(page, t.recipe.ingredients);
  await page.context().setOffline(true);
  await page.getByRole("link", { name: t.cooking.leave }).click();
  await expect(page).toHaveURL("/");
  await page.waitForTimeout(1000);
  await expect(page.getByRole("button", { name: /Rote-Linsen-Dal/ })).toBeVisible();
});

const FAILURES = { "refuses at once": 0, "hangs and then fails": 3000 };
for (const [name, delay] of Object.entries(FAILURES)) {
  test(`the week stays when the server ${name}`, async ({ page }) => {
    await page.getByRole("link", { name: /kochen$/ }).click();
    await isAt(page, t.recipe.ingredients);
    let failures = 0;
    await page.route("**/*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      await route.abort(delay ? "timedout" : "connectionrefused");
      failures++;
    });
    await page.getByRole("link", { name: t.cooking.leave }).click();
    await expect(page).toHaveURL("/");
    await expect.poll(() => failures).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("button", { name: /Rote-Linsen-Dal/ })).toBeVisible();
  });
}

test("a page that was loaded again at the end still knows the way back", async ({ page }) => {
  await page.goto("/rezepte");
  await page.goto("/");
  await page.getByRole("link", { name: /kochen$/ }).click();
  const answer = page.waitForResponse((response) => response.request().method() === "POST");
  await jump(page, t.cooking.dishUp);
  await (await answer).finished();
  await expect(page).toHaveURL(/anrichten$/);
  // The router writes the history once more after the answer.
  await page.waitForTimeout(500);
  await page.reload();
  await isAt(page, t.cooking.dishUp);
  await page.getByRole("link", { name: t.cooking.leave }).click();
  await expect(page).toHaveURL("/");
  await page.goBack();
  await expect(page).toHaveURL("/rezepte");
});

test("two taps on the cross leave once", async ({ page }) => {
  await page.goto("/rezepte");
  await page.getByRole("link", { name: /Rote-Linsen-Dal/ }).click();
  await page.getByRole("link", { name: t.cooking.title, exact: true }).click();
  await expect(page).toHaveURL(`/plan/${meal}/kochen`);
  await isAt(page, t.recipe.ingredients);
  await page.getByRole("link", { name: t.cooking.leave }).evaluate((cross: HTMLElement) => {
    cross.click();
    cross.click();
  });
  await expect(page).toHaveURL(`/rezepte/${dal}`);
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(`/rezepte/${dal}`);
});

test("somebody who has typed the address goes to the week, wherever they were before", async ({ page }) => {
  await page.getByRole("link", { name: /kochen$/ }).click();
  await isAt(page, t.recipe.ingredients);
  await page.goto("/einstellungen");
  await page.goto(`/plan/${meal}/kochen`);
  await isAt(page, t.recipe.ingredients);
  await page.getByRole("link", { name: t.cooking.leave }).click();
  await expect(page).toHaveURL("/");
});

test("the plates are for those who eat now, also if the screen was never off", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await expect(plate(page, "Anna")).toContainText("200 g");
  await back(page).click();
  await isAt(page, step(count));
  await planDinner(kitchen.ctx, { id: meal, version: 1, date: today, recipeId: dal, eaters: [kitchen.anna, kitchen.beat], servingsToCook: 2 });
  await page.getByRole("button", { name: t.cooking.dishUp }).click();
  await expect(plate(page, "Anna")).toContainText("600 g");
  await expect(page.getByLabel(t.cooking.weight)).toHaveValue("1200");
});

test("without a connection nothing is marked, and nothing is lost", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await page.context().setOffline(true);
  await cooked(page).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await expect(plate(page, "Anna")).toContainText("200 g");
  await page.context().setOffline(false);
  await cooked(page).click();
  await expect(page.getByRole("status").getByText(t.cooking.isCooked)).toBeVisible();
  expect(await statusOf(meal)).toBe("cooked");
});

test("weights that cannot be are said beside their field", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  const [weight, pot] = [page.getByLabel(t.cooking.weight), page.getByLabel(t.cooking.pot)];
  await weight.fill("2,5");
  await expect(weight).toHaveAccessibleDescription(new RegExp(t.cooking.invalidWeight));
  await weight.fill("2500");
  await pot.fill("2600");
  await expect(pot).toHaveAccessibleDescription(new RegExp(t.cooking.potTooHeavy));
  await expect(plate(page, "Anna")).toContainText("1 Portion");
  // Going back a step does not lose them.
  await pot.fill("500");
  await back(page).click();
  await page.getByRole("button", { name: t.cooking.dishUp }).click();
  await expect(weight).toHaveValue("2500");
  await expect(pot).toHaveValue("500");
});

test("the back button closes what is open, and then leaves at once", async ({ page }) => {
  await page.getByRole("link", { name: /kochen$/ }).click();
  await next(page).click();
  await next(page).click();
  await page.getByRole("navigation").getByRole("button", { name: t.recipe.ingredients }).click();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await isAt(page, step(2));
  await jump(page, new RegExp(DAL_STEPS[3]!.slice(0, 40)));
  await isAt(page, step(4));
  await expect(page).toHaveURL(/\?schritt=4$/);
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("the arrow keys turn the page, but not in a field or below a sheet", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen`);
  await turnFirst(page, () => page.keyboard.press("ArrowRight"), t.recipe.ingredients, step(1));
  await page.keyboard.press("ArrowLeft");
  await isAt(page, t.recipe.ingredients);
  // Nothing comes before the first page.
  await page.keyboard.press("ArrowLeft");
  await isAt(page, t.recipe.ingredients);
  await page.getByRole("checkbox").first().focus();
  await page.keyboard.press("ArrowRight");
  await isAt(page, step(1));
  // What had the focus is gone, so the page has it.
  await expect(page.getByRole("heading", { level: 2 })).toBeFocused();
  // Held down, it turns one page and not all of them.
  for (let i = 0; i < 4; i++) await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await isAt(page, step(2));
  await page.keyboard.press("ArrowLeft");
  await isAt(page, step(1));
  await page.keyboard.press("Control+ArrowRight");
  await page.getByRole("button", { name: t.cooking.steps }).click();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await isAt(page, step(1));
  // On a button, the focus stays for the next press.
  await next(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await isAt(page, step(3));
  await expect(next(page)).toBeFocused();
  await jump(page, t.cooking.dishUp);
  await page.getByLabel(t.cooking.weight).fill("1200");
  await page.keyboard.press("ArrowLeft");
  await isAt(page, t.cooking.dishUp);
});

test("a swipe turns the page, and scrolling does not", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen?schritt=2`);
  const touch = await page.context().newCDPSession(page);
  const swipe = async (from: [number, number], to: [number, number]) => {
    const at = ([x, y]: [number, number]) => [{ x, y }];
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(to) });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await turnFirst(page, () => swipe([300, 300], [100, 310]), step(2), step(3));
  await swipe([100, 300], [300, 310]);
  await isAt(page, step(2));
  await swipe([300, 500], [220, 300]);
  // From the edge, a phone goes back a page.
  await swipe([5, 300], [200, 300]);
  await isAt(page, step(2));
  await jump(page, t.cooking.dishUp);
  const field = (await page.getByLabel(t.cooking.weight).boundingBox())!;
  await swipe([field.x + 50, field.y + 20], [field.x + 250, field.y + 20]);
  await isAt(page, t.cooking.dishUp);
});

test("the screen stays on until somebody leaves", async ({ page }) => {
  await page.addInitScript(() => {
    const log: string[] = [];
    let isVisible = true;
    Object.assign(window, {
      log,
      show: (visible: boolean) => {
        isVisible = visible;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    });
    Object.defineProperty(document, "visibilityState", { get: () => (isVisible ? "visible" : "hidden") });
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async (type: string) => {
          log.push(`on ${type}`);
          const lock = {
            released: false,
            release: async () => {
              lock.released = true;
              log.push("off");
            },
          };
          // As browsers do when the page is hidden.
          document.addEventListener("visibilitychange", () => !isVisible && (lock.released = true));
          return lock;
        },
      },
    });
  });
  const log = () => page.evaluate(() => (window as unknown as { log: string[] }).log);
  const show = (visible: boolean) => page.evaluate((to) => (window as unknown as { show: (visible: boolean) => void }).show(to), visible);
  await page.goto("/");
  await page.getByRole("link", { name: /kochen$/ }).click();
  await isAt(page, t.recipe.ingredients);
  await expect.poll(log).toEqual(["on screen"]);
  await next(page).click();
  await show(true);
  expect(await log()).toEqual(["on screen"]);
  await show(false);
  await show(true);
  await expect.poll(log).toEqual(["on screen", "on screen"]);
  await page.getByRole("link", { name: t.cooking.leave }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(log).toEqual(["on screen", "on screen", "off"]);
});

test("where the screen cannot be kept on, nothing is said about it", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "wakeLock", { value: { request: () => Promise.reject(new DOMException("Low battery", "NotAllowedError")) } }));
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(`/plan/${meal}/kochen`);
  await next(page).click();
  await isAt(page, step(1));
  await expect(page.getByRole("alert").filter({ hasText: /./ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a meal of another week leads back there, and only a dish can be cooked", async ({ page }) => {
  const later = addDays(mondayOf(today), 9);
  const id = await planDinner(kitchen.ctx, { date: later, recipeId: dal, eaters: [kitchen.anna] });
  await page.goto(`/plan/${id}/kochen`);
  await page.getByRole("link", { name: t.cooking.leave }).click();
  await expect(page).toHaveURL(`/?woche=${later}`);
  for (const path of [`/plan/${dal}/kochen`, "/plan/nonsense/kochen", `/rezepte/${meal}/kochen`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
  }
});

test("hidden goals stay hidden", async ({ page }) => {
  await db`update person set goal_kcal = 23471, goal_protein = 1733, goals_visible = false where id = ${kitchen.beat}`;
  const answers: Promise<string>[] = [];
  page.on("response", (response) => {
    if (response.url().includes("/kochen")) answers.push(response.text().catch(() => ""));
  });
  await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
  await expect(plate(page, "Beat")).toBeVisible();
  const all = (await Promise.all(answers)).join("");
  expect(all).toContain("Beat");
  expect(withoutIds(all)).not.toMatch(/23471|1733/);
});

/** The colour that lies behind something. */
const behind = (at: Locator) =>
  at.evaluate((element) => {
    for (let one: Element | null = element; one; one = one.parentElement) {
      const colour = getComputedStyle(one).backgroundColor;
      if (colour !== "rgba(0, 0, 0, 0)") return colour;
    }
    return null;
  });

// One day with white letters, and one with dark ones.
const DAYS = [
  // In the dark, its button is a little lighter than its colour, as it could hardly be told from the ground.
  { name: "Monday", number: 0, colour: "rgb(161, 29, 92)", letters: "rgb(255, 255, 255)", inTheDark: "color(srgb 0.686667 0.246667 0.456667)" },
  { name: "Thursday", number: 3, colour: "rgb(255, 202, 44)", letters: "rgb(23, 21, 26)", inTheDark: "rgb(255, 202, 44)" },
];
const GROUNDS = { light: "rgb(255, 255, 255)", dark: "rgb(19, 18, 21)" };
for (const colorScheme of ["light", "dark"] as const) {
  test(`the screen has the colour of the day that the meal is planned for, in the ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const word = next(page).getByText(t.cooking.next);
    for (const { name, number, colour, letters, inTheDark } of DAYS) {
      const id = await planDinner(kitchen.ctx, { date: addDays(mondayOf(today), 7 + number), recipeId: dal, eaters: [kitchen.anna] });
      await page.goto(`/plan/${id}/kochen?schritt=1`);
      await isAt(page, step(1));
      await expect(page.locator("[data-day]"), name).toHaveAttribute("data-day", String(number));
      // In the dark, only what stands out has the colour of the day.
      const isLight = colorScheme === "light";
      expect(await behind(page.getByRole("main")), name).toBe(isLight ? colour : GROUNDS.dark);
      expect(await behind(word), name).toBe(isLight ? letters : inTheDark);
      await expect(word, name).toHaveCSS("color", isLight ? colour : letters);
    }
    // Without a meal there is no day.
    await page.goto(`/rezepte/${dal}/kochen?schritt=1`);
    await isAt(page, step(1));
    await expect(page.locator("[data-day]")).toHaveCount(0);
    expect(await behind(page.getByRole("main"))).toBe(GROUNDS[colorScheme]);
  });
}

test("the day is always written where its colour is", async ({ page }) => {
  const id = await planDinner(kitchen.ctx, { date: addDays(mondayOf(today), 10), recipeId: dal, eaters: [kitchen.anna] });
  const day = page.getByRole("banner").getByText("Donnerstag", { exact: true });
  const steps = page.getByRole("button", { name: t.cooking.steps });
  const middle = async (what: Locator) => {
    const { y, height } = (await what.boundingBox())!;
    return y + height / 2;
  };
  const isInSheet = async () => {
    const when = sheet(page).getByText(/^Donnerstag, .*Abendessen$/);
    await expect(when).toBeVisible();
    // With large text, a word that is too long for its line breaks at a syllable.
    await expect(when).toHaveCSS("hyphens", "auto");
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/plan/${id}/kochen?schritt=2`);
  await expect(day).toBeVisible();
  // At the other end of the row.
  expect(Math.abs((await middle(day)) - (await middle(steps)))).toBeLessThanOrEqual(2);
  await steps.click();
  await isInSheet();
  await sheet(page).getByRole("button", { name: t.actions.close }).click();
  await page.getByRole("navigation").getByRole("button", { name: t.recipe.ingredients }).click();
  await isInSheet();
  // Without a meal there is no day.
  await page.goto(`/rezepte/${dal}/kochen?schritt=2`);
  await expect(steps).toBeVisible();
  await expect(page.getByRole("banner").getByText(/tag$|^Mittwoch$/)).toHaveCount(0);
});

test("there is one part for every step, and a single bar for many of them", async ({ page }) => {
  const parts = page.locator("[data-progress] > *");
  const widths = async () => (await parts.evaluateAll((all) => all.map((part) => part.getBoundingClientRect().width))).map(Math.round);
  for (const [steps, shown] of [[3, 3], [12, 12], [20, 1]] as const) {
    const id = await createDal(kitchen.ctx, { title: `Dal in ${steps} Schritten`, steps: Array.from({ length: steps }, (_, i) => `Rühren, zum ${i + 1}. Mal.`) });
    await page.goto(`/rezepte/${id}/kochen?schritt=2`);
    await expect(page.getByRole("button", { name: fill(t.cooking.step, { number: 2, count: steps }) })).toBeVisible();
    await expect(parts).toHaveCount(shown);
    const [first, ...others] = await widths();
    for (const width of others) expect(Math.abs(width - first!)).toBeLessThanOrEqual(1);
    // What is still to come is thinner, so that nobody needs the colour to tell.
    const bars = shown > 1 ? parts : parts.locator("rect");
    const heights = await bars.evaluateAll((all) => all.map((bar) => bar.getBoundingClientRect().height));
    if (shown > 1) {
      expect(heights.slice(0, 2)).toEqual([10, 10]);
      expect(new Set(heights.slice(2))).toEqual(new Set([5]));
      continue;
    }
    expect(heights).toEqual([5, 10]);
    // Two of twenty.
    const { width } = (await parts.boundingBox())!;
    const done = (await parts.locator("rect").last().boundingBox())!;
    expect(done.width / width).toBeCloseTo(0.1, 2);
  }
});

test("the name of a dish is never cut off", async ({ page }) => {
  const title = "Grossmutters Älplermagronen mit karamellisierten Zwiebeln, gebratenem Speck, Apfelschnitzen und einem Rest Greyerzer";
  const id = await createDal(kitchen.ctx, { title });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/rezepte/${id}/kochen?schritt=1`);
  const name = page.getByRole("heading", { level: 1 });
  await expect(name).toHaveText(title);
  expect(await name.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
});

for (const text of [100, 200]) {
  test(`what has the focus never lies behind the buttons at the bottom, with text at ${text} %`, async ({ page }) => {
    await lookThrough(page, { name: "", width: 320, height: 568, text });
    const top = async () => (await page.getByRole("navigation").boundingBox())!.y;
    const inSight = async (what: Locator) => {
      await expect(what).toBeVisible();
      await what.focus();
      await expect(what).toBeFocused();
      const { y, height } = (await what.boundingBox())!;
      expect(y + height).toBeLessThan(await top());
    };
    await page.goto(`/plan/${meal}/kochen`);
    const lines = page.getByRole("main").getByRole("checkbox");
    await expect(lines).toHaveCount(7);
    for (let i = 0; i < 7; i++) await inSight(lines.nth(i));
    await page.goto(`/plan/${meal}/kochen?schritt=anrichten`);
    await inSight(page.getByLabel(t.cooking.weight));
    await inSight(page.getByLabel(t.cooking.pot));
  });
}

test("with large text on a small phone, a third of the screen is left for the step", async ({ page }) => {
  await lookThrough(page, { name: "", width: 320, height: 568, text: 200 });
  await page.goto(`/plan/${meal}/kochen?schritt=1`);
  const text = page.getByText(DAL_STEPS[0]!);
  await expect(text).toBeVisible();
  const top = (await text.boundingBox())!.y;
  const bottom = (await page.getByRole("navigation").boundingBox())!.y;
  expect(bottom - top).toBeGreaterThan(568 / 3);
});

test("a hint is text beside an icon, and not a box", async ({ page }) => {
  const later = await planDinner(kitchen.ctx, { date: addDays(today, 3), recipeId: dal, eaters: [kitchen.anna] });
  const hints = { [`/plan/${meal}/kochen?schritt=3`]: plural(t.cooking.amountsInText, 4, "de-CH"), [`/plan/${later}/kochen?schritt=anrichten`]: fill(t.cooking.otherDay, { day: dayText(addDays(today, 3)) }) };
  for (const [path, text] of Object.entries(hints)) {
    await page.goto(path);
    const hint = page.getByRole("main").locator("p", { hasText: text });
    await expect(hint).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(hint.locator("svg")).toBeVisible();
  }
});
