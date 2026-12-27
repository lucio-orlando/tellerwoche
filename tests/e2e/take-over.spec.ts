import { expect, type Locator, type Page, test } from "@playwright/test";
import sharp from "sharp";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { MAX_TAKEN } from "@/domain/taking-over";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook, planWeek, type RecipeName } from "./swiss-week";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** This week is taken over into the next one, so that every day of that lies ahead whenever the tests run. */
const thisMonday = mondayOf(todayInZurich());
const monday = addDays(thisMonday, 7);
const weekUrl = `/?woche=${monday}`;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await db`update person set goal_kcal = 2000, goals_visible = true where id in (${kitchen.anna}, ${kitchen.beat})`;
  recipes = await cookbook(kitchen.ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const day = (page: Page, name: string) => page.locator("[data-week]").getByRole("region", { name });
const planOn = (name: string) => fill(t.week.add, { day: name });
/** Also those of the days that are closed. */
const mealsIn = (page: Page) => page.locator("[data-week] section li");
const sheet = (page: Page) => page.getByRole("dialog");
const opener = (page: Page) => page.getByRole("button", { name: t.takeOver.title });
const submit = (page: Page) => sheet(page).getByRole("button", { name: /übernehmen/i });
const undo = (page: Page) => page.getByRole("button", { name: t.takeOver.undo });
const box = (page: Page, name: string | RegExp) => sheet(page).getByRole("checkbox", { name, exact: typeof name === "string" });
const countPlanned = async () => Number((await db`select count(*) as count from planned_meal where date >= ${monday}`)[0]!.count);
const note = (date: string, text: string) => saveMeal(kitchen.ctx, { type: "note", date, slot: "abendessen", text, eaters: [] });
const openSheet = async (page: Page) => {
  await page.goto(weekUrl);
  await opener(page).click();
  await expect(sheet(page).getByRole("checkbox").first()).toBeVisible();
};

test("an empty week becomes a full one in two taps, and is empty again after undoing it", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await page.goto(weekUrl);
  await expect(day(page, "Montag").getByRole("button", { name: planOn("Montag") })).toBeVisible();
  await opener(page).click();
  await expect(sheet(page).getByText(t.week.current)).toBeVisible();
  await expect(submit(page)).toHaveText("12 Mahlzeiten übernehmen");
  await submit(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("12 Mahlzeiten übernommen")).toBeVisible();
  await expect(mealsIn(page)).toHaveCount(12);
  await openDay(page, addDays(monday, 2));
  await expect(day(page, "Mittwoch").getByRole("button", { name: /Pouletcurry/ })).toContainText("Rest vom Dienstag");
  await openDay(page, addDays(monday, 6));
  await expect(day(page, "Sonntag").getByRole("button", { name: /Stroganoff/ })).toContainText("2 Gäste");
  expect(await countPlanned()).toBe(12);
  await undo(page).click();
  await expect(page.getByText(t.takeOver.undone)).toBeVisible();
  await expect(mealsIn(page)).toHaveCount(0);
  await expect(day(page, "Montag").getByRole("button", { name: planOn("Montag") })).toBeVisible();
  expect(await countPlanned()).toBe(0);
});

test("on a phone, a current week with meals has the button below its days, and every other week above them", async ({ page }) => {
  await planWeek(kitchen, recipes, addDays(thisMonday, -7));
  const isAbove = async () => {
    const first = page.locator("[data-week] section").first();
    const last = page.locator("[data-week] section").last();
    await expect(opener(page)).toHaveCount(1);
    const [button, top, end] = [(await opener(page).boundingBox())!, (await first.boundingBox())!, (await last.boundingBox())!];
    expect(button.y + button.height <= top.y || button.y >= end.y + end.height).toBe(true);
    return button.y < top.y;
  };
  await page.reload();
  expect(await isAbove()).toBe(true);
  await note(addDays(thisMonday, 6), "Fondue bei Oma");
  await page.reload();
  await expect(day(page, "Sonntag")).toContainText("Fondue bei Oma");
  expect(await isAbove()).toBe(false);
  await page.setViewportSize({ width: 1280, height: 800 });
  expect(await isAbove()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await note(monday, "Raclette");
  await page.goto(weekUrl);
  await expect(day(page, "Montag")).toContainText("Raclette");
  expect(await isAbove()).toBe(true);
});

test("what would stand beside something else is only taken if somebody ticks it", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await note(monday, "Fondue bei Oma");
  await openSheet(page);
  await expect(box(page, /Kürbissuppe/)).not.toBeChecked();
  await expect(box(page, /Kürbissuppe/)).toHaveAccessibleDescription(`Abendessen · ${t.takeOver.isBeside}`);
  await expect(submit(page)).toHaveText("11 Mahlzeiten übernehmen");
  // A day as a whole, there and back.
  await box(page, "Samstag").uncheck();
  await expect(box(page, /Älplermagronen/)).not.toBeChecked();
  await expect(submit(page)).toHaveText("8 Mahlzeiten übernehmen");
  await box(page, "Samstag").check();
  await box(page, "Montag").check();
  await expect(box(page, /Kürbissuppe/)).toBeChecked();
  // Without the curry, there is nothing left of it either.
  const leftover = sheet(page).getByRole("region", { name: "Mittwoch" }).getByRole("checkbox", { name: /Pouletcurry/ });
  const dish = sheet(page).getByRole("region", { name: "Dienstag" }).getByRole("checkbox", { name: /Pouletcurry/ });
  await dish.uncheck();
  await expect(leftover).toBeDisabled();
  await expect(leftover).toHaveAccessibleDescription(`Mittagessen · ${t.takeOver.withDish}`);
  await expect(submit(page)).toHaveText("10 Mahlzeiten übernehmen");
  await submit(page).click();
  await expect(sheet(page)).toHaveCount(0);
  // Until the meals have come, there is nothing to open.
  await expect(day(page, "Montag")).toContainText("Kürbissuppe");
  await openDay(page, monday);
  await expect(day(page, "Montag").getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  await expect(day(page, "Montag").getByRole("button", { name: /Fondue bei Oma/ })).toBeVisible();
  await expect(mealsIn(page).filter({ hasText: "Pouletcurry" })).toHaveCount(0);
  // Undoing it leaves what was there before.
  await undo(page).click();
  await expect(mealsIn(page)).toHaveCount(1);
});

test("without a tick, the sheet asks for one", async ({ page }) => {
  await note(thisMonday, "Fondue");
  await openSheet(page);
  await box(page, "Fondue").uncheck();
  await submit(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.takeOverNothing);
  await box(page, "Fondue").check();
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
});

test("the last eight weeks can be paged through, past the empty ones", async ({ page }) => {
  await note(addDays(monday, -14), "Vor zwei Wochen");
  await note(addDays(monday, -7 * 5), "Vor fünf Wochen");
  await note(addDays(monday, -7 * 9), "Zu lange her");
  await openSheet(page);
  const step = (name: string) => sheet(page).getByRole("button", { name });
  // The last one with meals comes first.
  await expect(box(page, "Vor zwei Wochen")).toBeChecked();
  await expect(step(t.takeOver.later)).toHaveAttribute("aria-disabled", "true");
  await step(t.takeOver.earlier).click();
  await expect(box(page, "Vor fünf Wochen")).toBeChecked();
  await expect(step(t.takeOver.earlier)).toHaveAttribute("aria-disabled", "true");
  await expect(step(t.takeOver.earlier)).toBeFocused();
  await step(t.takeOver.later).click();
  await expect(box(page, "Vor zwei Wochen")).toBeChecked();
  await submit(page).click();
  // Until the meals have come, there is nothing to open.
  await expect(day(page, "Montag")).toContainText("Vor zwei Wochen");
  await openDay(page, monday);
  await expect(day(page, "Montag").getByRole("button", { name: /Vor zwei Wochen/ })).toBeVisible();
});

test("an answer that never comes keeps nobody waiting, and nothing is planned twice", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await openSheet(page);
  // The server gets it, but nobody hears of that.
  await page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
  });
  await submit(page).click();
  await expect(sheet(page).getByRole("button", { name: t.takeOver.pending })).toBeVisible();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.takeOverUnconfirmed, { timeout: 15_000 });
  expect(await countPlanned()).toBe(12);
  // Only the same request can be sent again.
  await expect(box(page, /Kürbissuppe/)).toBeDisabled();
  await page.unroute("**/*");
  await submit(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("12 Mahlzeiten übernommen")).toBeVisible();
  expect(await countPlanned()).toBe(12);
  await undo(page).click();
  await expect(mealsIn(page)).toHaveCount(0);
});

test("without a connection, the choice stays, and undoing can be tried again", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await openSheet(page);
  await box(page, "Samstag").uncheck();
  const offline = () => page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await offline();
  await submit(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.takeOverUnconfirmed);
  await expect(submit(page)).toHaveText("9 Mahlzeiten übernehmen");
  await page.unroute("**/*");
  await submit(page).click();
  await expect(mealsIn(page)).toHaveCount(9);
  await offline();
  await undo(page).click();
  await expect(page.getByText(t.takeOver.undoUnconfirmed)).toBeVisible();
  await page.unroute("**/*");
  await undo(page).click();
  await expect(mealsIn(page)).toHaveCount(0);
});

test("a week that cannot be loaded can be tried again", async ({ page }) => {
  await note(thisMonday, "Fondue");
  await page.goto(weekUrl);
  await page.route("**/plan/uebernehmen*", (route) => route.abort());
  await opener(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.takeOver.failed);
  await page.unroute("**/plan/uebernehmen*");
  await sheet(page).getByRole("button", { name: t.plan.tryAgain }).click();
  await expect(box(page, "Fondue")).toBeChecked();
});

test("whoever plans something there first is not overlooked", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await openSheet(page);
  await box(page, "Mittwoch").uncheck();
  await note(monday, "Fondue bei Oma");
  await submit(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.takeOverChanged);
  await expect(box(page, /Kürbissuppe/)).not.toBeChecked();
  await expect(box(page, /Kürbissuppe/)).toHaveAccessibleDescription(`Abendessen · ${t.takeOver.isBeside}`);
  // What somebody has decided stays.
  await expect(box(page, "Mittwoch")).not.toBeChecked();
  expect(await countPlanned()).toBe(1);
  await submit(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(mealsIn(page)).toHaveCount(10);
});

test("undoing it leaves what somebody has changed since, and says so", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await openSheet(page);
  await submit(page).click();
  await expect(mealsIn(page)).toHaveCount(12);
  const [changed] = await db`select id from planned_meal where date = ${monday}`;
  await saveMeal(kitchen.ctx, { id: changed!.id, version: 1, type: "note", date: monday, slot: "abendessen", text: "Fondue bei Oma", eaters: [] });
  await undo(page).click();
  const kept = `${t.takeOver.undone} ${fill(t.takeOver.kept.one, { count: 1 })}`;
  await expect(page.getByText(kept)).toBeVisible();
  await expect(mealsIn(page)).toHaveCount(1);
  await openDay(page, monday);
  await expect(day(page, "Montag").getByRole("button", { name: /Fondue bei Oma/ })).toBeVisible();
});

test("the offer to undo it stays while meals are looked at and changed", async ({ page }) => {
  await planWeek(kitchen, recipes, thisMonday);
  await openSheet(page);
  await submit(page).click();
  await expect(undo(page)).toBeVisible();
  // Only a look. Until the meals have come, there is nothing to open.
  await expect(day(page, "Montag")).toContainText("Kürbissuppe");
  await openDay(page, monday);
  await day(page, "Montag").getByRole("button", { name: /Kürbissuppe/ }).click();
  await expect(sheet(page).getByRole("button", { name: t.plan.menu })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(undo(page)).toBeVisible();
  // The sheet for another week, too. Whoever closes that is back where they were.
  await opener(page).click();
  await expect(sheet(page).getByRole("checkbox").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
  // A change, which stays.
  await day(page, "Montag").getByRole("button", { name: /Kürbissuppe/ }).click();
  await sheet(page).getByRole("button", { name: t.plan.cookMore }).click();
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(undo(page)).toBeInViewport({ ratio: 1 });
  await undo(page).click();
  await expect(page.getByText(`${t.takeOver.undone} ${fill(t.takeOver.kept.one, { count: 1 })}`)).toBeVisible();
  await expect(mealsIn(page)).toHaveCount(1);
});

test("the offer to undo it ends when somebody closes it or takes over more, and is only there in its week", async ({ page }) => {
  await note(thisMonday, "Fondue");
  await note(addDays(thisMonday, 1), "Raclette");
  const take = async (count: number) => {
    await submit(page).click();
    await expect(page.getByText(count === 1 ? "1 Mahlzeit übernommen" : `${count} Mahlzeiten übernommen`)).toBeVisible();
  };
  await openSheet(page);
  await box(page, "Raclette").uncheck();
  await take(1);
  await opener(page).click();
  await take(1);
  // Of the second time only.
  await expect(undo(page)).toBeFocused();
  await undo(page).click();
  await expect(mealsIn(page)).toHaveCount(1);
  await openDay(page, monday);
  await expect(day(page, "Montag").getByRole("button", { name: /Fondue/ })).toBeVisible();

  await opener(page).click();
  await take(1);
  await page.getByRole("button", { name: t.actions.close }).click();
  await expect(undo(page)).toHaveCount(0);

  await page.goto(`/?woche=${addDays(monday, 7)}`);
  await opener(page).click();
  await take(2);
  await page.getByRole("link", { name: t.week.forward }).click();
  await expect(undo(page)).toHaveCount(0);
  await page.getByRole("link", { name: t.week.back }).click();
  await expect(mealsIn(page)).toHaveCount(2);
  await undo(page).click();
  await expect(mealsIn(page)).toHaveCount(0);
});

test("a tick for a place with something planned does not count for what comes there later", async ({ page }) => {
  await note(thisMonday, "Raclette");
  await note(monday, "Fondue bei Oma");
  await openSheet(page);
  await box(page, "Raclette").check();
  await note(monday, "Fondue bei Opa");
  await submit(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.takeOverChanged);
  await expect(box(page, "Raclette")).not.toBeChecked();
  expect(await countPlanned()).toBe(2);
});

test("a week that does not come can be tried again after ten seconds", async ({ page }) => {
  await note(thisMonday, "Fondue");
  await page.goto(weekUrl);
  await page.route("**/plan/uebernehmen*", () => {});
  await opener(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.takeOver.failed, { timeout: 12_000 });
  await page.unroute("**/plan/uebernehmen*");
  await sheet(page).getByRole("button", { name: t.plan.tryAgain }).click();
  await expect(box(page, "Fondue")).toBeChecked();
});

test("more meals than can be taken over at once are refused before anything is sent", async ({ page }) => {
  await note(thisMonday, "Fondue");
  await db`
    insert into planned_meal (id, household_id, date, slot, type, note)
    select gen_random_uuid(), household_id, date, slot, type, note from planned_meal, generate_series(1, ${MAX_TAKEN}) where date = ${thisMonday}`;
  await openSheet(page);
  await submit(page).click();
  await expect(sheet(page).getByRole("alert")).toHaveText("Höchstens 150 Mahlzeiten auf einmal. Nimm ein paar weg.");
  expect(await countPlanned()).toBe(0);
});

for (const look of [{ colorScheme: "light" }, { colorScheme: "dark" }, { colorScheme: "light", forcedColors: "active" }, { colorScheme: "dark", forcedColors: "active" }] as const) {
  test(`a box that cannot be ticked looks different from an empty one: ${Object.values(look).join(", ")}`, async ({ page }) => {
    await planWeek(kitchen, recipes, thisMonday);
    await page.emulateMedia(look);
    await openSheet(page);
    const curry = (name: string) => sheet(page).getByRole("region", { name }).getByRole("checkbox", { name: /Pouletcurry/ });
    await curry("Dienstag").uncheck();
    await expect(curry("Mittwoch")).toBeDisabled();
    await box(page, /Lauchwähe/).focus();
    const [empty, disabled] = [await pixelsOf(curry("Dienstag")), await pixelsOf(curry("Mittwoch"))];
    const isOther = empty.map((light, i) => (Math.max(light, disabled[i]!) + 0.05) / (Math.min(light, disabled[i]!) + 0.05) >= 2);
    expect(isOther.filter(Boolean).length / isOther.length).toBeGreaterThan(0.1);
  });
}

/** How light each point of it is, from 0 to 1. */
async function pixelsOf(element: Locator): Promise<number[]> {
  const { data, info } = await sharp(await element.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return Array.from({ length: info.width * info.height }, (_, i) => {
    const [red, green, blue] = [0, 1, 2].map((channel) => linear(data[i * info.channels + channel]! / 255)) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  });
}

for (const width of [390, 1280]) {
  test(`everything works with the keyboard alone at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await planWeek(kitchen, recipes, thisMonday);
    await note(addDays(monday, 2), "Fondue");
    await page.goto(weekUrl);
    await expect(opener(page)).toHaveCount(1);
    await opener(page).focus();
    await page.keyboard.press("Enter");
    await expect(submit(page)).toHaveText("11 Mahlzeiten übernehmen");
    await box(page, "Montag").focus();
    await page.keyboard.press("Space");
    await expect(submit(page)).toHaveText("10 Mahlzeiten übernehmen");
    // Closed, it gives the focus back.
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(opener(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(submit(page)).toHaveText("11 Mahlzeiten übernehmen");
    await submit(page).focus();
    await page.keyboard.press("Enter");
    await expect(undo(page)).toBeFocused();
    await expect(mealsIn(page)).toHaveCount(12);
    await page.keyboard.press("Enter");
    await expect(mealsIn(page)).toHaveCount(1);
    await expect(page.getByRole("button", { name: planOn("Montag") })).toBeFocused();
  });
}

test("the back button closes the sheet and stays in the week", async ({ page }) => {
  await note(thisMonday, "Fondue");
  await page.goto("/rezepte");
  await openSheet(page);
  await page.goBack();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page).toHaveURL(weekUrl);
  await opener(page).click();
  await submit(page).click();
  await expect(undo(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => "sheet" in (history.state ?? {}))).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL("/rezepte");
});

test("it is only offered where it can do something", async ({ page }) => {
  await page.goto(weekUrl);
  // Nobody has planned anything yet.
  await expect(day(page, "Montag").getByRole("button", { name: planOn("Montag") })).toBeVisible();
  await expect(opener(page)).toHaveCount(0);
  await note(addDays(thisMonday, -21), "Fondue");
  await page.reload();
  await expect(opener(page)).toBeVisible();
  await page.goto("/");
  await expect(opener(page)).toBeVisible();
  // A week that is over.
  await page.goto(`/?woche=${addDays(thisMonday, -14)}`);
  await expect(page.getByRole("heading", { name: t.week.emptyPastTitle })).toBeVisible();
  await expect(opener(page)).toHaveCount(0);
});

test("neither the goals of others nor their portions are sent along", async ({ browser }) => {
  await db`update person set goal_kcal = 23471, goals_visible = false where id = ${kitchen.anna}`;
  await planWeek(kitchen, recipes, thisMonday);
  const context = await browser.newContext({ locale: "de-CH", baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  await signIn({ page, t }, member);
  await expect(page).toHaveURL("/");
  const answer = await page.request.get(`/plan/uebernehmen?woche=${monday}`);
  const text = await answer.text();
  expect(answer.status()).toBe(200);
  expect(text).toContain("Kürbissuppe");
  for (const secret of [kitchen.anna, "23471", "share", "goal", "eaters"]) expect(text).not.toContain(secret);
  for (const wrong of [`woche=${addDays(monday, 1)}`, `woche=${monday}&vor=9`, "woche=2026-02-31", ""]) {
    expect((await page.request.get(`/plan/uebernehmen?${wrong}`)).status(), wrong).toBe(400);
  }
  await context.clearCookies();
  expect((await page.request.get(`/plan/uebernehmen?woche=${monday}`)).status()).toBe(401);
  await context.close();
});
