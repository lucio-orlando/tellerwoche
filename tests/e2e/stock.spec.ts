import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import { todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import type { MealInput } from "@/server/meal-input";
import { saveMeal } from "@/server/plan";
import { getStock, recordChange, setTracking } from "@/server/stock";
import { updateFoodPrefs } from "@/server/foods";
import { mark } from "../integration/plan-helpers";
import { PERSON_HEADER } from "@/person-header";
import { APP_URL, member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { addNotch, goThrough, loseMilk, PLACES_TO_LOOK, PLACES_WITH_A_NOTE } from "./in-sight";
import { fillPantry, markRegulars } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed } from "./swiss-week";
import { shortestRest } from "./syllables";
import { isInside, lookThrough, VIEWS } from "./views";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
let kitchen: Awaited<ReturnType<typeof createKitchen>>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
});

async function arrive(page: Page) {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: t.stock.title, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.stock.title })).toBeVisible();
}

const sheet = (page: Page) => page.getByRole("dialog");
const search = (page: Page) => page.getByRole("searchbox");
const row = (page: Page, name: string) => page.locator("main li").filter({ has: page.getByText(name, { exact: true }) });
const open = (page: Page, name: string) => row(page, name).getByRole("button").first().click();
const amount = (page: Page) => sheet(page).getByLabel(t.stock.amount);
const press = (page: Page, name: string | RegExp) => sheet(page).getByRole("button", { name, exact: true }).click();
const state = (page: Page, food: string, name: string) => row(page, food).getByRole("button", { name, exact: true });
const stockOf = async (name: string) => (await getStock(kitchen.ctx, [await foodNamed(name)])).values().next().value!;
const check = async (name: string, grams: number) => recordChange(kitchen.ctx, { reason: "check", foodId: await foodNamed(name), grams });
const undo = (page: Page, change: string) => sheet(page).getByRole("button", { name: fill(t.stock.undoOf, { change }) });

/** Sends what the page says about the stock or does in the sheet through `handle`. */
const onChange = (page: Page, handle: (route: Route) => Promise<void> | void, times?: number) =>
  page.route(/\/vorrat(\/[0-9a-f-]{36})?$/, (route) => (route.request().method() === "GET" ? route.fallback() : handle(route)), { times });
const reconnect = (page: Page) => page.unrouteAll({ behavior: "ignoreErrors" });
/** The next change reaches the server, but its answer never comes back. */
const loseNextAnswer = (page: Page) =>
  onChange(page, async (route) => {
    await route.fetch();
    await route.abort();
  }, 1);
/** The changes reach the server, but nothing comes back, also not what counts now. */
const loseAnswers = async (page: Page) => {
  await page.route(/\/vorrat\/[0-9a-f-]{36}$/, (route) => route.abort());
  await onChange(page, async (route) => {
    await route.fetch();
    await route.abort();
  });
};
/** Longer than anybody has to wait. */
const LATE = { timeout: 13_000 };
/** What was tapped shows at once, so only this tells that the server has answered. */
const answered = (page: Page, method: "GET" | "PUT") =>
  page.waitForResponse((response) => response.request().method() === method && /\/vorrat\/[0-9a-f-]{36}$/.test(response.url()));
/** Only once it says something. */
const note = (page: Page) => page.getByRole("banner").getByRole("alert").filter({ has: page.locator("*") });

test("the first food is found, entered and shown", async ({ page }) => {
  await arrive(page);
  await expect(page.getByRole("heading", { name: t.stock.emptyTitle })).toBeVisible();
  await page.getByRole("button", { name: t.stock.emptyAction }).click();
  await expect(search(page)).toBeFocused();
  await page.keyboard.type("reis");
  await expect(page.getByRole("heading", { name: t.stock.addable })).toBeVisible();
  await open(page, "Reis");
  await expect(amount(page)).toHaveValue("");
  await press(page, t.actions.save);
  await expect(amount(page)).toHaveAccessibleDescription(t.stock.amountWrong);
  await amount(page).fill("1'500");
  await expect(amount(page)).toHaveAccessibleDescription(/1.5 kg/);
  await amount(page).press("Enter");
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Reis: 1.5 kg" })).toBeVisible();
  await expect(search(page)).toHaveValue("");
  await expect(search(page)).toBeFocused();
  await expect(page.getByRole("region", { name: t.sections.vorrat }).getByText("1.5 kg")).toBeVisible();
  expect((await stockOf("Reis")).grams).toBe(1500);
});

test("one tap says whether a food is there, and nothing jumps away", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await arrive(page);
  await expect(state(page, "Milch", "Knapp")).toHaveAttribute("aria-pressed", "true");
  await state(page, "Milch", "Leer").click();
  await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await stockOf("Milch")).state).toBe("out");
  await expect(page.getByRole("region", { name: t.stock.low }).getByText("Milch", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText(/^Aufgebraucht/).click();
  await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
});

test("what runs out comes first, and what is changed stays where it is until the page is opened again", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await arrive(page);
  const [low, dairy] = [page.getByRole("region", { name: t.stock.low }), page.getByRole("region", { name: t.sections.milch_eier })];
  await expect(page.getByRole("region").first()).toHaveAccessibleName(t.stock.low);
  await expect(low.getByRole("listitem")).toHaveCount(3);
  await expect(dairy.getByText("Milch", { exact: true })).toHaveCount(0);
  await state(page, "Milch", "Da").click();
  await state(page, "Feta", "Knapp").click();
  // Also if it is said in the sheet.
  await open(page, "Banane");
  await press(page, "Leer");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(row(page, "Banane").getByRole("button").first()).toBeFocused();
  await expect.poll(async () => [(await stockOf("Milch")).state, (await stockOf("Feta")).state, (await stockOf("Banane")).state]).toEqual(["have", "low", "out"]);
  const isAsBefore = async () => {
    for (const name of ["Milch", "Banane"]) await expect(low.getByText(name, { exact: true })).toBeVisible();
    await expect(dairy.getByText("Feta", { exact: true })).toBeVisible();
  };
  await isAsBefore();
  await search(page).fill("Reis");
  await page.getByRole("button", { name: t.actions.clearSearch }).click();
  await isAsBefore();
  await page.reload();
  await expect(low.getByText("Feta", { exact: true })).toBeVisible();
  await expect(dairy.getByText("Milch", { exact: true })).toBeVisible();
  await expect(low.getByText("Banane", { exact: true })).toHaveCount(0);
});

test.describe("a food that runs out stays in its place until the page is opened again", () => {
  const low = (page: Page) => page.getByRole("region", { name: t.stock.low });
  const places = async (page: Page) => {
    const names = ["Banane", "Milch", "Apfel", "Butter"];
    return Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await row(page, name).boundingBox())!.y])));
  };
  test.beforeEach(async ({ page }) => {
    const is = { is: "have" } as const;
    await fillPantry(kitchen.ctx, { Banane: { is: "low" }, Milch: is, Apfel: is, Butter: is });
    await recordChange(kitchen.ctx, { reason: "check", foodId: await foodNamed("Milch"), state: "low" });
    await arrive(page);
    await expect(low(page).getByRole("listitem")).toHaveCount(2);
  });

  test("if its last change is taken back", async ({ page }) => {
    const before = await places(page);
    await open(page, "Milch");
    await undo(page, "Geprüft: Knapp").click();
    await expect(sheet(page).getByRole("button", { name: "Da", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(state(page, "Milch", "Da")).toHaveAttribute("aria-pressed", "true");
    await expect(row(page, "Milch").getByRole("button").first()).toBeFocused();
    expect(await places(page)).toEqual(before);
    await page.reload();
    await expect(page.getByRole("region", { name: t.sections.milch_eier }).getByText("Milch", { exact: true })).toBeVisible();
  });

  test("if it is counted in another way", async ({ page }) => {
    const before = await places(page);
    await open(page, "Milch");
    await press(page, t.stock.trackings.amount);
    await expect(amount(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(row(page, "Milch").getByRole("button").first()).toBeFocused();
    await expect(low(page).getByText("Milch", { exact: true })).toBeVisible();
    expect((await places(page)).Banane).toBe(before.Banane);
  });
});

test.describe("a food goes to where it belongs", () => {
  const section = (page: Page) => page.getByRole("region", { name: t.sections.milch_eier });
  const low = (page: Page) => page.getByRole("region", { name: t.stock.low });
  const gone = (page: Page) => page.locator("summary").filter({ hasText: "Aufgebraucht" });
  const isIn = (place: Locator, name: string) => expect(place.getByText(name, { exact: true })).toBeVisible();
  const clearSearch = (page: Page) => page.getByRole("button", { name: t.actions.clearSearch }).click();
  /** Lets the next change wait for its answer until the returned function is called. */
  const holdAnswer = async (page: Page, answer: (route: Route) => Promise<void>) => {
    const held = Promise.withResolvers<void>();
    await onChange(page, async (route) => {
      await held.promise;
      await answer(route);
    });
    return held.resolve;
  };
  test.beforeEach(async ({ page }) => {
    const is = { is: "have" } as const;
    await fillPantry(kitchen.ctx, { Banane: { is: "low" }, Milch: is, Apfel: is, Butter: is, Feta: { is: "out" }, Reis: { is: 500 } });
    await recordChange(kitchen.ctx, { reason: "check", foodId: await foodNamed("Milch"), state: "low" });
    await check("Reis", 300);
    await arrive(page);
    await expect(low(page).getByRole("listitem")).toHaveCount(2);
  });

  test("as soon as it is changed in a search, and does not move when the answer comes", async ({ page }) => {
    const answer = await holdAnswer(page, (route) => route.fallback());
    await search(page).fill("Feta");
    await state(page, "Feta", "Da").click();
    await clearSearch(page);
    await isIn(section(page), "Feta");
    const names = ["Banane", "Milch", "Apfel", "Butter", "Feta", "Reis"];
    const places = async () => Promise.all(names.map(async (name) => (await row(page, name).boundingBox())!.y));
    const before = await places();
    const isAnswered = answered(page, "PUT");
    answer();
    await isAnswered;
    await expect.poll(async () => (await stockOf("Feta")).state).toBe("have");
    // From now on, only the answer says so.
    await page.waitForTimeout(300);
    await expect(state(page, "Feta", "Da")).toHaveAttribute("aria-pressed", "true");
    expect(await places()).toEqual(before);
    await expect(search(page)).toBeFocused();
  });

  test("if it is changed in the sheet during a search", async ({ page }) => {
    await search(page).fill("Milch");
    await open(page, "Milch");
    await press(page, "Leer");
    await page.keyboard.press("Escape");
    await expect(row(page, "Milch").getByRole("button").first()).toBeFocused();
    await clearSearch(page);
    await expect(row(page, "Milch")).toBeHidden();
    await gone(page).click();
    await expect(state(page, "Milch", "Leer")).toBeVisible();
  });

  test("and back again if the change in a search has failed", async ({ page }) => {
    const fail = await holdAnswer(page, (route) => route.abort());
    await search(page).fill("Milch");
    await state(page, "Milch", "Da").click();
    await clearSearch(page);
    await isIn(section(page), "Milch");
    fail();
    await isIn(low(page), "Milch");
    await expect(state(page, "Milch", "Knapp")).toHaveAttribute("aria-pressed", "true");
  });

  test("if changes are taken back in a search, also after one that has left it where it was", async ({ page }) => {
    await state(page, "Milch", "Leer").click();
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("out");
    await isIn(low(page), "Milch");
    await search(page).fill("Milch");
    await open(page, "Milch");
    for (const change of ["Geprüft: Leer", "Geprüft: Knapp"]) await undo(page, change).click();
    await expect(sheet(page).getByRole("button", { name: "Da", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await clearSearch(page);
    await isIn(section(page), "Milch");
  });

  test("once an amount is saved, also after another way to count", async ({ page }) => {
    await open(page, "Milch");
    await press(page, t.stock.trackings.amount);
    await amount(page).fill("500");
    await press(page, t.actions.save);
    await expect(sheet(page)).toHaveCount(0);
    await isIn(section(page), "Milch");
    await expect(row(page, "Milch")).toContainText("500 g");
    await expect(row(page, "Milch").getByRole("button")).toBeFocused();
  });

  test("once it is used up, also after its last change was taken back", async ({ page }) => {
    await open(page, "Reis");
    await undo(page, "Geprüft: 300 g").click();
    await expect(amount(page)).toHaveValue("500");
    await press(page, t.stock.usedUp);
    await expect(sheet(page)).toHaveCount(0);
    await expect(gone(page)).toBeFocused();
    await expect(row(page, "Reis")).toBeHidden();
    await gone(page).click();
    await expect(row(page, "Reis")).toBeVisible();
  });
});

test("confirming one food after the other moves nothing under the finger", async ({ page }) => {
  await fillPantry(kitchen.ctx, { Butter: { is: "have", daysAgo: 25 }, Feta: { is: "have", daysAgo: 25 }, Greyerzer: { is: "have", daysAgo: 25 }, Zucker: { is: 900 } });
  await arrive(page);
  await expect(row(page, "Greyerzer")).toContainText("nicht geprüft");
  const places = async () => (await Promise.all(["Butter", "Feta", "Greyerzer", "Zucker"].map((name) => row(page, name).boundingBox()))).map((box) => box!.y);
  const before = await places();
  for (const name of ["Butter", "Feta", "Greyerzer"]) {
    await state(page, name, "Da").click();
    await expect(row(page, name)).not.toContainText("nicht geprüft");
  }
  expect(await places()).toEqual(before);
});

test("a doubtful state is confirmed with a tap on it", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await arrive(page);
  await expect(row(page, "Greyerzer")).toContainText("Seit 25 Tagen nicht geprüft");
  await state(page, "Greyerzer", "Da").click();
  await expect(row(page, "Greyerzer")).not.toContainText("nicht geprüft");
  await expect.poll(async () => (await stockOf("Greyerzer")).doubtful).toBe(false);
});

test("a food can be added with one tap from the search", async ({ page }) => {
  await arrive(page);
  await search(page).fill("Butter, ges");
  await state(page, "Butter, gesalzen", "Da").click();
  await expect(state(page, "Butter, gesalzen", "Da")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await stockOf("Butter, gesalzen")).state).toBe("have");
  await page.getByRole("button", { name: t.actions.clearSearch }).click();
  await expect(page.getByRole("region", { name: t.sections.milch_eier }).getByText("Butter, gesalzen")).toBeVisible();
});

test("an amount changes by pieces, and the estimate is confirmed", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await arrive(page);
  await expect(row(page, "Zwiebel")).toContainText("6 Stück (600 g)");
  await expect(row(page, "Reis")).toContainText("ca. 1.5 kg");
  await open(page, "Zwiebel");
  await press(page, "Weniger Zwiebel");
  await press(page, "Weniger Zwiebel");
  await expect(amount(page)).toHaveValue("400");
  await press(page, t.actions.save);
  await expect(row(page, "Zwiebel")).toContainText("4 Stück (400 g)");
  await expect(row(page, "Zwiebel").getByRole("button")).toBeFocused();
  await open(page, "Reis");
  await press(page, t.stock.confirm);
  await expect(row(page, "Reis")).not.toContainText("ca.");
  await open(page, "Reis");
  await press(page, t.stock.usedUp);
  await expect(sheet(page)).toHaveCount(0);
  // The row has moved into the fold, which gets the focus.
  await expect(page.locator("summary").filter({ hasText: "Aufgebraucht" })).toBeFocused();
  expect((await stockOf("Reis")).grams).toBe(0);
});

test("whoever saves an amount that has changed meanwhile sees what is true now", async ({ page }) => {
  await check("Reis", 500);
  await arrive(page);
  await open(page, "Reis");
  await check("Reis", 200);
  await press(page, t.stock.confirm);
  await expect(sheet(page).getByRole("alert")).toContainText("Jetzt gilt: 200 g. Stimmt deine Angabe trotzdem, tipp nochmals auf «Speichern».");
  await expect(amount(page)).toHaveValue("500");
  expect((await stockOf("Reis")).grams).toBe(200);
  await press(page, t.actions.save);
  await expect(sheet(page)).toHaveCount(0);
  await expect(row(page, "Reis")).toContainText("500 g");
});

test("an amount counts from the stock that was there when somebody began to type", async ({ page }) => {
  await check("Zwiebel", 600);
  await arrive(page);
  await check("Zwiebel", 200);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/vorrat\/[0-9a-f-]{36}$/, async (route) => {
    await held;
    await route.continue();
  }, { times: 1 });
  await open(page, "Zwiebel");
  await press(page, "Weniger Zwiebel");
  await expect(amount(page)).toHaveValue("500");
  release();
  await expect(undo(page, "Geprüft: 2 Stück")).toBeVisible();
  await press(page, t.actions.save);
  await expect(sheet(page).getByRole("alert")).toContainText("Jetzt gilt: 2 Stück (200 g)");
  expect((await stockOf("Zwiebel")).grams).toBe(200);
  await press(page, t.actions.save);
  await expect(sheet(page)).toHaveCount(0);
  expect((await stockOf("Zwiebel")).grams).toBe(500);
});

test("a conflict names the button that was meant, and a food that is counted in another way says so", async ({ page }) => {
  await check("Reis", 500);
  await arrive(page);
  await open(page, "Reis");
  await expect(undo(page, "Geprüft: 500 g")).toBeVisible();
  await check("Reis", 680);
  await press(page, t.stock.usedUp);
  await expect(sheet(page).getByRole("alert")).toContainText("tipp nochmals auf «Aufgebraucht».");
  await amount(page).fill("300");
  await setTracking(kitchen.ctx, await foodNamed("Reis"), "simple");
  await press(page, t.actions.save);
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.trackingChanged);
  await expect(amount(page)).toHaveCount(0);
});

test("an amount can have a unit, and a wrong one is explained once, at the field", async ({ page }) => {
  await check("Reis", 500);
  await arrive(page);
  await open(page, "Reis");
  for (const [wrong, why] of [["viel", t.stock.amountWrong], ["99999999", t.stock.amountTooMuch]] as const) {
    await amount(page).fill(wrong);
    await press(page, t.actions.save);
    await expect(amount(page)).toBeFocused();
    await expect(amount(page)).toHaveAccessibleDescription(why);
    await expect(sheet(page).getByText(why)).toHaveCount(1);
    await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  }
  await amount(page).fill("1.5 kg");
  await expect(amount(page)).toHaveAccessibleDescription("1.5 kg");
  await press(page, t.actions.save);
  await expect(sheet(page)).toHaveCount(0);
  expect((await stockOf("Reis")).grams).toBe(1500);
});

test("a typed amount is not dropped without a word", async ({ page }) => {
  await check("Reis", 500);
  await arrive(page);
  const question = page.getByRole("alertdialog", { name: t.stock.discardTitle });
  await open(page, "Reis");
  await amount(page).fill("300");
  for (const close of [() => page.keyboard.press("Escape"), () => press(page, t.actions.close), () => page.goBack()]) {
    await close();
    await question.getByRole("button", { name: t.actions.cancel }).click();
    await expect(question).toHaveCount(0);
    await expect(amount(page)).toHaveValue("300");
  }
  await page.goBack();
  await question.getByRole("button", { name: t.stock.discard }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL("/vorrat");
  // Without anything typed, there is nothing to ask.
  await open(page, "Reis");
  await expect(amount(page)).toHaveValue("500");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
});

test("the last changes can be taken back, and say why not", async ({ page }) => {
  await check("Teigwaren", 1000);
  await recordChange(kitchen.ctx, { reason: "bought", foodId: await foodNamed("Teigwaren"), grams: 500 });
  // Dinner ends at nine. Later than that, a check of just now would have seen the stock without it.
  await db`update stock_change set at = at - interval '1 day'`;
  const recipes = await cookbook(kitchen.ctx);
  const meal = { type: "recipe", date: todayInZurich(), slot: "abendessen", recipeId: recipes.magronen, eaters: [kitchen.anna], guests: 0, servingsToCook: 4 } satisfies MealInput;
  await mark(kitchen.ctx, await saveMeal(kitchen.ctx, meal), "cooked");
  await arrive(page);
  await expect(row(page, "Teigwaren")).toContainText("ca. 1.18 kg");
  await open(page, "Teigwaren");
  await expect(sheet(page)).toContainText("Für «Älplermagronen mit Apfelmus»");
  await expect(sheet(page)).toContainText(t.stock.noUndo.cooked);
  await undo(page, "Gekauft: +500 g").click();
  await expect(sheet(page).getByRole("status")).toHaveText(fill(t.stock.undone, { stock: "ca. 680 g" }));
  await expect(sheet(page).getByRole("status")).toBeFocused();
  await expect(undo(page, "Gekauft: +500 g")).toHaveCount(0);
  await expect(amount(page)).toHaveValue("680");
  // Somebody else is faster.
  await db`update stock_change set voided_at = now() where reason = 'check'`;
  await undo(page, "Geprüft: 1 kg").click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.undoneAlready);
  await sheet(page).getByRole("link", { name: t.stock.toMeal }).click();
  await expect(page).toHaveURL(`/?woche=${todayInZurich()}`);
  // The page that the browser has kept is read again. The next test empties the database, which must not happen meanwhile.
  const readAgain = page.waitForResponse((response) => new URL(response.url()).pathname === "/vorrat");
  await page.goBack();
  await expect(page).toHaveURL("/vorrat");
  await (await readAgain).finished();
});

test("going back without a connection shows what is known", async ({ page, context }) => {
  await check("Reis", 500);
  await arrive(page);
  await page.getByRole("link", { name: t.shopping.title, exact: true }).click();
  await expect(page).toHaveURL("/einkauf");
  await context.setOffline(true);
  await page.goBack();
  await page.waitForTimeout(1000);
  await expect(row(page, "Reis")).toContainText("500 g");
});

test("how a food is counted and whether it is regular", async ({ page }) => {
  await check("Reis", 500);
  await arrive(page);
  await open(page, "Reis");
  await sheet(page).getByRole("switch", { name: t.stock.regular }).click();
  await expect(sheet(page).getByRole("switch")).toBeChecked();
  await press(page, t.stock.trackings.simple);
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("500 g");
  await question.getByRole("button", { name: t.stock.switchTracking }).click();
  await expect(sheet(page).getByRole("button", { name: "Da", exact: true })).toHaveAttribute("aria-pressed", "true");
  await sheet(page).getByRole("button", { name: "Knapp", exact: true }).click();
  await expect(sheet(page).getByRole("button", { name: "Knapp", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet(page).locator("[aria-busy]")).toHaveAttribute("aria-busy", "false");
  await page.keyboard.press("Escape");
  await expect(state(page, "Reis", "Knapp")).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, "Reis")).toContainText(t.stock.regular);
  await expect.poll(async () => (await stockOf("Reis")).state).toBe("low");
});

test("a food of one's own is created and entered in one go", async ({ page }) => {
  await arrive(page);
  await search(page).fill("Omas Granola");
  await expect(page.getByText(fill(t.stock.nothingFound, { search: "Omas Granola" }))).toBeVisible();
  await page.getByRole("button", { name: t.ownFood.title }).click();
  await expect(sheet(page).getByLabel(t.ownFood.name)).toHaveValue("Omas Granola");
  await sheet(page).getByLabel(t.ownFood.section).selectOption("vorrat");
  for (const [name, value] of Object.entries({ kcal: "450", protein: "10", fat: "18", carbs: "60" })) {
    await sheet(page).getByLabel(t.goals.fields[name as "kcal"]).fill(value);
  }
  await press(page, t.ownFood.submit);
  await amount(page).fill("350");
  await press(page, t.actions.save);
  await expect(row(page, "Omas Granola")).toContainText("350 g");
});

test("what nobody can tell is folded away, with regular foods in it", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await markRegulars(kitchen.ctx);
  await arrive(page);
  const fold = page.locator("details").filter({ hasText: /^Unklar/ });
  await expect(fold.getByText("Kaffee löslich")).toBeHidden();
  await fold.locator("summary").click();
  await expect(row(page, "Kaffee löslich")).toContainText(t.stock.enter);
});

test("what nobody can tell stays open after the first amount, and as somebody has left it", async ({ page }) => {
  await markRegulars(kitchen.ctx);
  await arrive(page);
  await expect(row(page, "Kaffee löslich")).toBeVisible();
  await open(page, "Reis");
  await amount(page).fill("500");
  await press(page, t.actions.save);
  await expect(page.getByRole("region", { name: t.sections.vorrat }).getByText("Reis", { exact: true })).toBeVisible();
  await expect(row(page, "Kaffee löslich")).toBeVisible();
  await page.locator("summary").filter({ hasText: "Unklar" }).click();
  await search(page).fill("Reis");
  await page.getByRole("button", { name: t.actions.clearSearch }).click();
  await expect(row(page, "Kaffee löslich")).toBeHidden();
});

test.describe("what stays in sight", () => {
  const scan = (page: Page) => page.getByRole("main").getByRole("link", { name: t.scan.title, exact: true });

  for (const { name, viewport, hasNotch } of PLACES_TO_LOOK) {
    test(`does not hide the row that the keyboard is on, on ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      if (hasNotch) await addNotch(page);
      await fillPantry(kitchen.ctx);
      await arrive(page);
      await goThrough(page, page.locator("main li button").first(), page.locator("main summary").last());
    });
  }

  for (const place of PLACES_WITH_A_NOTE) {
    test(`brings the row that the keyboard is on above a note, on ${place.name}`, async ({ page }) => {
      await lookThrough(page, place);
      await fillPantry(kitchen.ctx);
      await arrive(page);
      await loseMilk(page);
      await goThrough(page, page.locator("main li button").first(), page.locator("main summary").last(), place.enough);
    });
  }

  for (const width of [900, 1280, 1600]) {
    test(`has nothing of the list beside or above it at ${width} pixels`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await fillPantry(kitchen.ctx);
      await arrive(page);
      const field = search(page);
      for (const top of [150, 173, 211, 340]) {
        await page.evaluate((top) => scrollTo(0, top), top);
        const { y, height } = (await field.boundingBox())!;
        await expect(scan(page)).toBeInViewport({ ratio: 1 });
        const seen = await page.evaluate(
          (bottom) => {
            const rows = new Set<string>();
            for (let y = 1; y < bottom; y += 6) {
              for (let x = 2; x < innerWidth; x += 12) {
                const row = document.elementFromPoint(x, y)?.closest("main :is(li, section, details)");
                if (row) rows.add(row.textContent!.slice(0, 40));
              }
            }
            return [...rows];
          },
          y + height,
        );
        expect(seen, `scrolled by ${top}`).toEqual([]);
      }
    });
  }

  test("is scanning, also on a very small phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2));
    await expect(scan(page)).toHaveCount(1);
    await expect(scan(page)).toBeInViewport({ ratio: 1 });
    await expect(search(page)).toBeInViewport({ ratio: 1 });
  });

  for (const [name, width, height, text] of [["large text", 390, 844, 200], ["a phone on its side", 844, 390, 100]] as const) {
    test(`has no room for scanning with ${name}, so it stands before the list`, async ({ page }) => {
      await lookThrough(page, { name, width, height, text });
      await fillPantry(kitchen.ctx);
      await arrive(page);
      const [link, first] = [(await scan(page).boundingBox())!, (await page.getByRole("region", { name: t.stock.low }).boundingBox())!];
      expect(link.y + link.height).toBeLessThan(first.y);
    });
  }
});

test("on a wide screen, no department changes its column when a food is used up, also after a search", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await fillPantry(kitchen.ctx, { Apfel: { is: "have" }, Karotte: { is: 300 }, Milch: { is: "have" }, Reis: { is: 500 }, Mehl: { is: 500 }, Zucker: { is: 500 } });
  await arrive(page);
  const columns = async () => {
    const shown = await page.getByRole("region").all();
    return Object.fromEntries(await Promise.all(shown.map(async (one) => [await one.getByRole("heading").innerText(), (await one.boundingBox())!.x])));
  };
  const before = await columns();
  expect(new Set(Object.values(before)).size).toBe(2);
  for (const name of ["Reis", "Mehl"]) {
    await open(page, name);
    await press(page, t.stock.usedUp);
    await expect(sheet(page)).toHaveCount(0);
    expect(await columns()).toEqual(before);
  }
  await search(page).fill("Zucker");
  await expect(page.getByRole("region", { name: t.stock.found })).toBeVisible();
  await page.getByRole("button", { name: t.actions.clearSearch }).click();
  expect(await columns()).toEqual(before);
});

test("a name leaves no rest of one or two letters on the line of its icons", async ({ page }) => {
  const names = ["Milchschokolade", "Haferflocken", "Olivenöl", "Mozzarella", "Greyerzer", "Apfelmus, ungezuckert", "Kichererbsen, gekocht"];
  for (const name of names) await setTracking(kitchen.ctx, await foodNamed(name), "simple");
  await fillPantry(kitchen.ctx, Object.fromEntries(names.map((name) => [name, { is: "have" }])));
  await arrive(page);
  for (const isRegular of [false, true]) {
    if (isRegular) {
      for (const name of names) await updateFoodPrefs(kitchen.ctx, await foodNamed(name), { regular: true });
      await page.reload();
      await expect(row(page, "Olivenöl")).toContainText(t.stock.regular);
    }
    for (let width = 260; width <= 420; width += 4) {
      await page.setViewportSize({ width, height: 844 });
      expect(await shortestRest(page.locator("main li button > span > span > span.hyphens-auto")), `${width} pixels, regular: ${isRegular}`).toBeGreaterThan(2);
    }
  }
});

test("with large text, a long word at the start of a name has a hyphen where its line ends", async ({ page }) => {
  const name = "Joghurtalternative aus Soja, nature";
  await setTracking(kitchen.ctx, await foodNamed(name), "simple");
  await fillPantry(kitchen.ctx, { [name]: { is: "have" } });
  await updateFoodPrefs(kitchen.ctx, await foodNamed(name), { regular: true });
  await lookThrough(page, { name: "", width: 320, height: 568, text: 200 });
  await arrive(page);
  const sticksOut = await page.getByText(name, { exact: true }).evaluate((element) => {
    // Then only a hyphen can still split a word, and one without sticks out.
    element.style.overflowWrap = "normal";
    const { right } = element.parentElement!.getBoundingClientRect();
    return [...element.getClientRects()].some((line) => line.right > right + 0.5);
  });
  expect(sticksOut).toBe(false);
});

test.describe("on a bad connection", () => {
  test("taps without an answer hold up nothing, go back and say so, on every page", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await onChange(page, () => {});
    await state(page, "Milch", "Leer").click();
    await state(page, "Banane", "Leer").click();
    await state(page, "Apfel", "Knapp").click();
    await expect(state(page, "Apfel", "Knapp")).toHaveAttribute("aria-pressed", "true");
    // It is said about the food, whatever list it stands in.
    await search(page).fill("Milch");
    await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: t.recipes.title, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: t.recipes.title })).toBeVisible({ timeout: 4000 });
    await expect(note(page)).toContainText("Milch, Banane, Apfel", LATE);
    await expect(note(page)).toContainText(t.errors.unconfirmed);
    await page.getByRole("link", { name: t.stock.title, exact: true }).click();
    await expect(state(page, "Milch", "Knapp")).toHaveAttribute("aria-pressed", "true");
    await expect(state(page, "Banane", "Knapp")).toHaveAttribute("aria-pressed", "true");
    await reconnect(page);
    await note(page).getByRole("button", { name: t.plan.tryAgain }).click();
    await expect(note(page)).toHaveCount(0);
    // Nobody has pressed anything in the list, so they are at once where they belong.
    await page.locator("summary").filter({ hasText: "Aufgebraucht" }).click();
    await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => [(await stockOf("Milch")).state, (await stockOf("Banane")).state, (await stockOf("Apfel")).state]).toEqual(["out", "out", "low"]);
    // The page that the browser has kept does not know of it.
    await page.goBack();
    await page.goForward();
    await page.locator("summary").filter({ hasText: "Aufgebraucht" }).click();
    await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
  });

  test("of several taps on one food, only the last is sent after the first", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const sent: unknown[] = [];
    await onChange(page, async (route) => {
      sent.push(route.request().postDataJSON());
      await held;
      await route.continue();
    });
    await state(page, "Milch", "Leer").click();
    await state(page, "Milch", "Da").click();
    await state(page, "Milch", "Knapp").click();
    await state(page, "Milch", "Da").click();
    await expect.poll(() => sent).toMatchObject([{ state: "out" }]);
    release();
    await expect.poll(() => sent).toMatchObject([{ state: "out" }, { state: "have" }]);
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("have");
    await expect(state(page, "Milch", "Da")).toHaveAttribute("aria-pressed", "true");
  });

  test("after a lost answer, nothing old is shown as certain, and it is read again at the latest when the note goes", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await loseAnswers(page);
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText(`Milch: ${t.errors.unconfirmed}`);
    await expect(state(page, "Milch", "Knapp")).toHaveAttribute("data-doubtful", "true");
    await expect(row(page, "Milch")).toContainText(t.stock.unconfirmed);
    await note(page).getByRole("button", { name: t.actions.dismiss }).click();
    await expect(note(page)).toHaveCount(0);
    // Without an answer, it stays like that.
    await expect(state(page, "Milch", "Knapp")).toHaveAttribute("data-doubtful", "true");
    await reconnect(page);
    await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true", { timeout: 8000 });
    await expect(row(page, "Milch")).not.toContainText(t.stock.unconfirmed);
    await expect(state(page, "Milch", "Leer")).not.toHaveAttribute("data-doubtful");

    await loseNextAnswer(page);
    const read = answered(page, "GET");
    await state(page, "Banane", "Leer").click();
    await read;
    await expect(state(page, "Banane", "Leer")).not.toHaveAttribute("data-doubtful");
    await expect(state(page, "Banane", "Leer")).toHaveAttribute("aria-pressed", "true");
    await expect(note(page)).toHaveCount(0);
  });

  test("after a lost answer, a tap on what is shown counts", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await loseAnswers(page);
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText("Milch");
    expect((await stockOf("Milch")).state).toBe("out");
    await reconnect(page);
    await state(page, "Milch", "Knapp").click();
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("low");
    await expect(state(page, "Milch", "Knapp")).toHaveAttribute("aria-pressed", "true");
    await expect(note(page)).toHaveCount(0);
    await expect(row(page, "Milch")).not.toContainText(t.stock.unconfirmed);
  });

  test("after a lost answer in the sheet, closing it reads the stock again", async ({ page }) => {
    await fillPantry(kitchen.ctx, { Milch: { is: "low" }, Reis: { is: 500 }, Mehl: { is: 800 } });
    await arrive(page);
    const close = async (question: boolean) => {
      // While something is saved, nothing closes the sheet.
      await expect(sheet(page).locator("[aria-busy=true]")).toHaveCount(0);
      await page.keyboard.press("Escape");
      const asks = page.getByRole("alertdialog", { name: t.stock.closeTitle });
      if (question) {
        await expect(asks).toContainText(t.errors.unconfirmed);
        await reconnect(page);
        await asks.getByRole("button", { name: t.actions.close }).click();
      }
      await expect(sheet(page)).toHaveCount(0);
    };
    await open(page, "Reis");
    await loseAnswers(page);
    await amount(page).fill("300");
    await press(page, t.actions.save);
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
    await close(true);
    await expect(row(page, "Reis")).toContainText("300 g", { timeout: 3000 });
    await expect(note(page)).toHaveCount(0);

    await open(page, "Mehl");
    await loseAnswers(page);
    await press(page, t.stock.usedUp);
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
    await close(false);
    await expect(note(page)).toContainText(`Mehl: ${t.errors.unconfirmed}`);
    await expect(row(page, "Mehl")).toContainText(t.stock.unconfirmed);
    await reconnect(page);
    await note(page).getByRole("button", { name: t.actions.dismiss }).click();
    await page.locator("summary").filter({ hasText: "Aufgebraucht" }).click();
    await expect(row(page, "Mehl")).toContainText("0 g");
    await expect(row(page, "Mehl")).not.toContainText(t.stock.unconfirmed);

    await open(page, "Milch");
    await loseAnswers(page);
    await press(page, "Leer");
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
    await expect(sheet(page).getByRole("button", { name: "Knapp", exact: true })).toHaveAttribute("data-doubtful", "true");
    await reconnect(page);
    await close(false);
    await expect(row(page, "Milch")).not.toContainText(t.stock.unconfirmed, { timeout: 3000 });
    await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
  });

  test("a server that fails after storing says no more than it knows", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await onChange(page, (route) => route.fulfill({ status: 500, json: { error: "unavailable" } }), 1);
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText(`Milch: ${t.errors.unconfirmed}`);
  });

  test("a tap that was held up on its way does not win over a newer one", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let late: Promise<number> | undefined;
    await onChange(page, (route) => {
      late = held.then(() => route.fetch()).then((response) => response.status());
    }, 1);
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText("Milch", LATE);
    // Only what is there is confirmed, so nothing but its time is new.
    const newer = answered(page, "PUT");
    await state(page, "Milch", "Knapp").click();
    await newer;
    await expect(row(page, "Milch")).not.toContainText(t.stock.unconfirmed);
    await expect(note(page)).toHaveCount(0);
    release();
    expect(await late).toBe(409);
    expect((await stockOf("Milch")).state).toBe("low");
  });

  test("whatever is saved about the food afterwards takes the note of a failed tap away", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await onChange(page, (route) => route.abort(), 1);
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText("Milch");
    await open(page, "Milch");
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await onChange(page, async (route) => {
      await held;
      await route.continue();
    }, 1);
    await press(page, t.stock.trackings.amount);
    // Nothing else can be pressed now, and that can be seen.
    await expect(sheet(page).locator("[aria-busy=true]").last()).toHaveCSS("opacity", "0.6");
    release();
    await expect(amount(page)).toBeVisible();
    await expect(sheet(page).getByRole("alert")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(note(page)).toHaveCount(0);
  });

  test("a tap after somebody else was faster says so and shows what counts", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await recordChange(kitchen.ctx, { reason: "check", foodId: await foodNamed("Milch"), state: "have" });
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText(`Milch: ${t.stock.changedMeanwhile}`);
    await expect(state(page, "Milch", "Da")).toHaveAttribute("aria-pressed", "true");
    await state(page, "Milch", "Leer").click();
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("out");
    await expect(note(page)).toHaveCount(0);
  });

  test("a tap that no longer fits says so and shows what is true", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await setTracking(kitchen.ctx, await foodNamed("Milch"), "amount");
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText(`Milch: ${t.errors.trackingChanged}`);
    await expect(note(page).getByRole("button", { name: t.plan.tryAgain })).toHaveCount(0);
    await expect(row(page, "Milch")).toContainText(t.stock.enter);
    await note(page).getByRole("button", { name: t.actions.dismiss }).click();
    await expect(note(page)).toHaveCount(0);
  });

  test("whoever is signed out meanwhile can sign in beside it and try the tap again", async ({ page, context }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    const cookies = await context.cookies();
    await context.clearCookies();
    await state(page, "Milch", "Leer").click();
    await expect(note(page)).toContainText(t.stock.signedOut);
    await expect(note(page).getByRole("link", { name: t.login.newTab })).toBeVisible();
    await context.addCookies(cookies);
    await note(page).getByRole("button", { name: t.plan.tryAgain }).click();
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("out");
  });

  test("the sheet waits ten seconds at most, and can be closed again", async ({ page }) => {
    await check("Reis", 500);
    await fillPantry(kitchen.ctx, { Milch: { is: "low" } });
    await arrive(page);
    await onChange(page, () => {});
    await open(page, "Reis");
    await sheet(page).getByRole("switch").click();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed, LATE);
    await expect(sheet(page).getByRole("switch")).not.toBeChecked();
    await amount(page).fill("300");
    await press(page, t.actions.save);
    await expect(sheet(page).getByRole("button", { name: t.plan.pending })).toBeVisible();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed, LATE);
    await expect(amount(page)).toHaveValue("300");
    await page.keyboard.press("Escape");
    await page.getByRole("alertdialog", { name: t.stock.closeTitle }).getByRole("button", { name: t.actions.close }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(note(page)).toContainText(`Reis: ${t.errors.unconfirmed}`);
    await open(page, "Milch");
    await press(page, "Leer");
    // A tap goes on without the sheet.
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(note(page)).toContainText("Milch", LATE);
    await page.getByRole("link", { name: t.recipes.title, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: t.recipes.title })).toBeVisible();
  });

  test("nobody leaves the sheet before an undo or a switch has its answer", async ({ page }) => {
    await fillPantry(kitchen.ctx, { Reis: { is: 500 } });
    await arrive(page);
    await open(page, "Reis");
    const leave = async () => {
      await page.keyboard.press("Escape");
      await page.goBack();
      await expect(sheet(page).locator("[aria-busy=true]").first()).toBeVisible();
    };
    for (const start of [() => sheet(page).getByRole("switch").click(), () => undo(page, "Geprüft: 500 g").click()]) {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await onChange(page, async (route) => {
        await held;
        await route.continue();
      }, 1);
      await start();
      await leave();
      release();
      await expect(sheet(page).locator("[aria-busy=true]")).toHaveCount(0);
    }
    await expect(sheet(page).getByRole("switch")).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
  });

  test("a search and the last changes say that they are loading", async ({ page }) => {
    await fillPantry(kitchen.ctx, { Reis: { is: 500 } });
    await arrive(page);
    await page.route(/\/vorrat\/.+$/, () => {});
    await search(page).fill("Milch");
    await expect(page.locator("main").getByText(t.loading)).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: t.stock.searchFailed })).toBeVisible(LATE);
    await search(page).fill("Reis");
    await open(page, "Reis");
    await expect(sheet(page).getByRole("heading", { name: t.stock.changes })).toBeVisible();
    await expect(sheet(page).getByText(t.loading)).toBeVisible();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.stock.changesFailed, LATE);
  });

  test("in the sheet, too, every press shows at once and none gets lost", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await open(page, "Milch");
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await onChange(page, async (route) => {
      await held;
      await route.continue();
    });
    const pressed = (name: string) => expect(sheet(page).getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
    await press(page, "Leer");
    await pressed("Leer");
    await press(page, "Da");
    await pressed("Da");
    await sheet(page).getByRole("switch").click();
    await expect(sheet(page).getByRole("switch")).toBeChecked();
    release();
    await expect(sheet(page).locator("[aria-busy]")).toHaveAttribute("aria-busy", "false");
    await pressed("Da");
    await expect(sheet(page).getByRole("switch")).toBeChecked();
    // The second tap goes out after the answer to the first one, and nothing in the sheet waits for it.
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("have");
  });

  test("an amount whose answer is lost can be saved again", async ({ page }) => {
    await check("Reis", 500);
    await arrive(page);
    await open(page, "Reis");
    await amount(page).fill("300");
    await loseAnswers(page);
    await press(page, t.actions.save);
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
    await expect(amount(page)).toHaveValue("300");
    await reconnect(page);
    await press(page, /^(Speichern|Stimmt so)$/);
    await expect(row(page, "Reis")).toContainText("300 g");
    expect((await stockOf("Reis")).grams).toBe(300);
  });

  test("an amount that turns out to be stored needs nothing more, and can be corrected", async ({ page }) => {
    await check("Reis", 500);
    await arrive(page);
    await open(page, "Reis");
    await amount(page).fill("300");
    await loseNextAnswer(page);
    await press(page, t.actions.save);
    await expect(sheet(page).getByRole("status")).toHaveText("Reis: 300 g");
    await expect(sheet(page).getByRole("alert")).toHaveCount(0);
    await amount(page).fill("200");
    await press(page, t.actions.save);
    await expect(sheet(page)).toHaveCount(0);
    expect((await stockOf("Reis")).grams).toBe(200);
  });

  test("an undo whose answer is lost is not done twice", async ({ page }) => {
    await check("Reis", 500);
    await check("Reis", 300);
    await arrive(page);
    await open(page, "Reis");
    await loseNextAnswer(page);
    await undo(page, "Geprüft: 300 g").click();
    // What counts now is read again, and nothing is uncertain any more.
    await expect(sheet(page).getByRole("status")).toHaveText("Reis: 500 g");
    await expect(sheet(page).getByRole("alert")).toHaveCount(0);
    await expect(amount(page)).toHaveValue("500");
    await expect(undo(page, "Geprüft: 300 g")).toHaveCount(0);
  });

  test("a food that is bought again and again stays so after a lost answer, and nothing more is said", async ({ page }) => {
    await check("Reis", 500);
    await arrive(page);
    await open(page, "Reis");
    await loseNextAnswer(page);
    const read = answered(page, "GET");
    await sheet(page).getByRole("switch").click();
    await read;
    await expect(sheet(page).locator("[aria-busy=true]")).toHaveCount(0);
    await expect(sheet(page).getByRole("switch")).toBeChecked();
    await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  });

  test("a search that fails says so and can be repeated", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await page.route("**/vorrat/suche*", (route) => route.fulfill({ status: 500, body: "" }), { times: 1 });
    await search(page).fill("Reis");
    // What is at home needs no connection.
    await expect(row(page, "Reis")).toContainText("ca. 1.5 kg");
    await expect(page.getByRole("alert").filter({ hasText: t.stock.searchFailed })).toBeVisible();
    await page.getByRole("button", { name: t.plan.tryAgain }).click();
    await expect(page.getByRole("heading", { name: t.stock.addable })).toBeVisible();
  });

  test("the last changes that fail to load can be loaded again", async ({ page }) => {
    await check("Reis", 500);
    await arrive(page);
    await page.route(/\/vorrat\/[0-9a-f-]{36}$/, (route) => route.abort(), { times: 1 });
    await open(page, "Reis");
    await expect(sheet(page).getByRole("alert")).toHaveText(t.stock.changesFailed);
    await press(page, t.plan.tryAgain);
    await expect(undo(page, "Geprüft: 500 g")).toBeVisible();
  });

  test("whoever is signed out meanwhile keeps what is typed", async ({ page }) => {
    await check("Reis", 500);
    await arrive(page);
    await open(page, "Reis");
    await amount(page).fill("350");
    await db`delete from session`;
    await page.context().clearCookies();
    await press(page, t.actions.save);
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.signedOut);
    await expect(amount(page)).toHaveValue("350");
    await expect(sheet(page).getByRole("link", { name: t.login.newTab })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("alertdialog").getByRole("button", { name: t.stock.discard }).click();
    await search(page).fill("Milch");
    await expect(page).toHaveURL("/login");
  });
});

test("what the browser asks for in between is only for the household", async ({ page, playwright }) => {
  await check("Reis", 500);
  const rice = await foodNamed("Reis");
  const stranger = await playwright.request.newContext({ baseURL: APP_URL });
  for (const path of [`/vorrat/${rice}`, "/vorrat/suche?suche=Reis"]) expect((await stranger.get(path)).status(), path).toBe(401);
  expect((await stranger.put(`/vorrat/${rice}`, { data: { grams: 0, seen: 500 } })).status()).toBe(401);
  await stranger.dispose();
  await arrive(page);
  // Somebody else can have signed in since the page was made.
  expect((await page.request.get(`/vorrat/${rice}`)).status()).toBe(409);
  const headers = { [PERSON_HEADER]: kitchen.ctx.personId };
  expect((await page.request.get(`/vorrat/${rice}`, { headers })).status()).toBe(200);
  for (const [path, status] of [["/vorrat/reis", 404], [`/vorrat/${crypto.randomUUID()}`, 404], ["/vorrat/suche", 400], [`/vorrat/suche?suche=${"x".repeat(201)}`, 400]] as const) {
    expect((await page.request.get(path, { headers })).status(), path).toBe(status);
  }
  const say = async (data: unknown, { food = rice, ...others }: Record<string, string> = {}) =>
    (await page.request.put(`/vorrat/${food}`, { data, headers: { origin: APP_URL, ...headers, ...others } })).status();
  const seenAt = (await stockOf("Reis")).confirmedAt!.toISOString();
  expect(await say({ grams: 0, seen: 500, seenAt }, { origin: "https://example.com" })).toBe(403);
  expect(await say({ grams: 0, seen: 500, seenAt }, { food: crypto.randomUUID() })).toBe(404);
  for (const wrong of [{}, null, { grams: 0, seen: 500 }, { grams: -1, seen: 500, seenAt }, { grams: 1e9, seen: 500, seenAt }, { state: "much", seenAt: null }, { state: "out" }, { state: "out", seenAt: "today" }, { state: "out", seenAt: null, grams: 0 }]) {
    expect(await say(wrong), JSON.stringify(wrong)).toBe(400);
  }
  expect(await say({ state: "out", more: "x".repeat(2000) })).toBe(413);
  expect(await say({ grams: 0, seen: 400, seenAt })).toBe(409);
  expect(await say({ grams: 0, seen: 500, seenAt: null })).toBe(409);
  expect(await say({ grams: 0, seen: 500, seenAt }, { [PERSON_HEADER]: crypto.randomUUID() })).toBe(409);
  expect((await stockOf("Reis")).grams).toBe(500);
  expect(await say({ grams: 0, seen: 500, seenAt })).toBe(200);
});

test("a member can do all of it with the keyboard alone", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await signIn({ page, t }, member);
  await expect(page).not.toHaveURL("/login");
  await page.goto("/vorrat");
  await search(page).focus();
  await page.keyboard.type("Mehl");
  await expect(row(page, "Mehl")).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(row(page, "Mehl").getByRole("button")).toBeFocused();
  await page.keyboard.press("Enter");
  await amount(page).focus();
  await page.keyboard.type("700");
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toHaveCount(0);
  await expect(search(page)).toBeFocused();
  expect((await stockOf("Mehl")).grams).toBe(700);
});

for (const view of [...VIEWS, { name: "a phone of 320 pixels with text at 200 %", width: 320, height: 640, text: 200 }]) {
  test(`the stock and the shop sections can be used on ${view.name}`, async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await markRegulars(kitchen.ctx);
    await lookThrough(page, view);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    const picture = async (name: string) => {
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/${name}-${view.width}x${view.height}-text${view.text}.png` });
    };
    await page.goto("/vorrat");
    await expect(row(page, "Banane")).toBeVisible();
    await isInside(page, "body");
    await picture("stock");
    await state(page, "Banane", "Da").click();
    await expect(state(page, "Banane", "Da")).toHaveAttribute("aria-pressed", "true");
    await open(page, "Zwiebel");
    await expect(undo(page, "Geprüft: 6 Stück")).toBeAttached();
    await isInside(page, "[role=dialog]");
    await picture("stock-amount");
    await press(page, "Mehr Zwiebel");
    await press(page, t.actions.save);
    await expect(row(page, "Zwiebel")).toContainText("7 Stück");
    await onChange(page, (route) => route.abort(), 1);
    await state(page, "Banane", "Leer").click();
    await expect(note(page)).toContainText(t.errors.unconfirmed);
    await isInside(page, "header");
    // It fades in.
    await expect(note(page).locator("div").first()).toHaveCSS("opacity", "1");
    await picture("stock-failed");
    await note(page).getByRole("button", { name: t.actions.dismiss }).click();
    await search(page).fill("milch");
    await expect(page.getByRole("heading", { name: t.stock.addable })).toBeVisible();
    await isInside(page, "main");

    await page.goto("/einstellungen/abteilungen");
    await page.getByRole("radio", { name: t.sections.brot }).check();
    await isInside(page, "main");
    await picture("sections");
    await page.getByRole("button", { name: t.shopSections.up }).click();
    await page.getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByText(t.success.saved)).toBeVisible();
  });
}

test("which state is chosen can be told in forced colours, and a doubtful one is still readable", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await page.emulateMedia({ forcedColors: "active" });
  await arrive(page);
  // Of the button and its text. Any other surface looks like the page, whatever its computed colour is.
  const coloursOf = (button: Element) => [getComputedStyle(button).backgroundColor, getComputedStyle(button).color];
  const highlight = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    Object.assign(probe.style, { backgroundColor: "Highlight", color: "HighlightText", forcedColorAdjust: "none" });
    const { backgroundColor, color } = getComputedStyle(probe);
    probe.remove();
    return [backgroundColor, color];
  });
  expect(await state(page, "Milch", t.stock.states.low).evaluate(coloursOf)).toEqual(highlight);
  const [, plain] = await state(page, "Milch", t.stock.states.have).evaluate(coloursOf);
  expect(plain).not.toBe(highlight[1]);
  // Nobody has looked at it for long.
  const cheese = state(page, "Greyerzer", t.stock.states.have);
  await expect(cheese).toHaveAttribute("data-doubtful");
  const [surface, text] = await cheese.evaluate(coloursOf);
  expect(surface).not.toBe(highlight[0]);
  expect(text).toBe(plain);
  await cheese.scrollIntoViewIfNeeded();
  if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/stock-forced-colours.png` });
});
