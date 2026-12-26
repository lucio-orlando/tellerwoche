import { expect, type Page, test } from "@playwright/test";
import { todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import type { MealInput } from "@/server/meal-input";
import { setMealStatus } from "@/server/meal-status";
import { saveMeal } from "@/server/plan";
import { getStock, recordChange } from "@/server/stock";
import { APP_URL, member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { fillPantry, markRegulars } from "./pantry";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed } from "./swiss-week";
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
const press = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const state = (page: Page, food: string, name: string) => row(page, food).getByRole("button", { name, exact: true });
const stockOf = async (name: string) => (await getStock(kitchen.ctx, [await foodNamed(name)])).values().next().value!;
const check = async (name: string, grams: number) => recordChange(kitchen.ctx, { reason: "check", foodId: await foodNamed(name), grams });
const undo = (page: Page, change: string) => sheet(page).getByRole("button", { name: new RegExp(`^${change.replace(/[+]/g, "\\$&")}.* zurücknehmen$`) });

/** The next change reaches the server, but its answer never comes back. */
const loseNextAnswer = (page: Page) =>
  page.route("**/vorrat", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  }, { times: 1 });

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
  await expect(amount(page)).toHaveAccessibleDescription(t.errors.invalidStock);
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
  await expect(page.getByRole("region", { name: t.sections.milch_eier }).getByText("Milch", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByText(/^Aufgebraucht/).click();
  await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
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
  await expect(sheet(page).getByRole("alert")).toContainText("Jetzt gilt: 200 g");
  await expect(amount(page)).toHaveValue("500");
  expect((await stockOf("Reis")).grams).toBe(200);
  await press(page, t.actions.save);
  await expect(sheet(page)).toHaveCount(0);
  await expect(row(page, "Reis")).toContainText("500 g");
});

test("the last changes can be taken back, and say why not", async ({ page }) => {
  await check("Teigwaren", 1000);
  await recordChange(kitchen.ctx, { reason: "bought", foodId: await foodNamed("Teigwaren"), grams: 500 });
  const recipes = await cookbook(kitchen.ctx);
  const meal = { type: "recipe", date: todayInZurich(), slot: "abendessen", recipeId: recipes.magronen, eaters: [kitchen.anna], guests: 0, servingsToCook: 4 } satisfies MealInput;
  await setMealStatus(kitchen.ctx, await saveMeal(kitchen.ctx, meal), "cooked");
  await arrive(page);
  await expect(row(page, "Teigwaren")).toContainText("ca. 1.18 kg");
  await open(page, "Teigwaren");
  await expect(sheet(page)).toContainText("Für «Älplermagronen mit Apfelmus»");
  await expect(sheet(page)).toContainText(t.stock.noUndo.cooked);
  await undo(page, "Gekauft: +500 g").click();
  await expect(sheet(page).getByRole("status")).toHaveText("Zurückgenommen. Jetzt gilt: ca. 680 g.");
  await expect(sheet(page).getByRole("status")).toBeFocused();
  await expect(undo(page, "Gekauft: +500 g")).toHaveCount(0);
  await expect(amount(page)).toHaveValue("680");
  // Somebody else is faster.
  await db`update stock_change set voided_at = now() where reason = 'check'`;
  await undo(page, "Geprüft: 1 kg").click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.undoneAlready);
  await sheet(page).getByRole("link", { name: t.stock.toMeal }).click();
  await expect(page).toHaveURL(`/?woche=${todayInZurich()}`);
  await page.goBack();
  await expect(page).toHaveURL("/vorrat");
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

test.describe("on a bad connection", () => {
  test("a tap shows at once, and goes back with a word if it fails", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/vorrat", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await held;
      await route.abort();
    }, { times: 1 });
    await state(page, "Milch", "Leer").click();
    await expect(state(page, "Milch", "Leer")).toHaveAttribute("aria-pressed", "true");
    release();
    await expect(row(page, "Milch").getByRole("alert")).toHaveText(t.stock.noAnswer);
    await expect(state(page, "Milch", "Knapp")).toHaveAttribute("aria-pressed", "true");
    await state(page, "Milch", "Leer").click();
    await expect(row(page, "Milch").getByRole("alert")).toHaveCount(0);
    await expect.poll(async () => (await stockOf("Milch")).state).toBe("out");
  });

  test("in the sheet, too, every press shows at once and none gets lost", async ({ page }) => {
    await fillPantry(kitchen.ctx);
    await arrive(page);
    await open(page, "Milch");
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/vorrat", async (route) => {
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
    expect((await stockOf("Milch")).state).toBe("have");
  });

  test("an amount whose answer can be saved again", async ({ page }) => {
    await check("Reis", 500);
    await arrive(page);
    await open(page, "Reis");
    await amount(page).fill("300");
    await loseNextAnswer(page);
    await press(page, t.actions.save);
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.noConnection);
    await expect(amount(page)).toHaveValue("300");
    await press(page, t.actions.save);
    await expect(row(page, "Reis")).toContainText("300 g");
    expect((await stockOf("Reis")).grams).toBe(300);
  });

  test("an undo whose answer is lost is not done twice", async ({ page }) => {
    await check("Reis", 500);
    await check("Reis", 300);
    await arrive(page);
    await open(page, "Reis");
    await loseNextAnswer(page);
    await undo(page, "Geprüft: 300 g").click();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.noConnection);
    await undo(page, "Geprüft: 300 g").click();
    await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.undoneAlready);
    await expect(amount(page)).toHaveValue("500");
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
    await search(page).fill("Milch");
    await expect(page).toHaveURL("/login");
  });
});

test("what the browser asks for in between is only for the household", async ({ page, playwright }) => {
  await check("Reis", 500);
  const rice = await foodNamed("Reis");
  const stranger = await playwright.request.newContext({ baseURL: APP_URL });
  for (const path of [`/vorrat/${rice}`, "/vorrat/suche?suche=Reis"]) expect((await stranger.get(path)).status(), path).toBe(401);
  await stranger.dispose();
  await arrive(page);
  expect((await page.request.get(`/vorrat/${rice}`)).status()).toBe(200);
  for (const [path, status] of [["/vorrat/reis", 404], [`/vorrat/${crypto.randomUUID()}`, 404], ["/vorrat/suche", 400], [`/vorrat/suche?suche=${"x".repeat(201)}`, 400]] as const) {
    expect((await page.request.get(path)).status(), path).toBe(status);
  }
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
