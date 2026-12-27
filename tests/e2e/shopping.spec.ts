import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { addDays, todayInZurich } from "@/domain/dates";
import { fill, plural } from "@/i18n/format";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { getActiveList } from "@/server/shopping";
import { APP_URL, member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { correct, itemNamed, itemsOf, monday, planShopping, startList, sunday, tick, tickAll, write } from "./shopping";
import { alert, API, bookedOf, dayButton, dayButtons, details, gets, group, line, openList as openListOf, place, posts, saved as savedOf, sheet } from "./shopping-page";
import { cookbook, foodNamed, planWeek } from "./swiss-week";
import { lookThrough } from "./views";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", actionTimeout: 10_000 });

const t = messages["de-CH"];
const texts = t.shopping;
let kitchen: Awaited<ReturnType<typeof createKitchen>>;

test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await planShopping(kitchen);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const openList = (page: Page, notes?: string[]) => openListOf(page, kitchen.ctx, notes);
const saved = (text: string, state: string) => savedOf(kitchen.ctx, text, state);

/** Everything planned is settled, so no department is there. */
async function openOwnOnly(page: Page, note: string) {
  await startList(kitchen.ctx);
  await tickAll(kitchen.ctx);
  await write(kitchen.ctx, note);
  await page.goto("/einkauf");
  await expect(line(page, note)).toBeVisible();
  await expect(group(page, t.sections.gemuese_fruechte)).toHaveCount(0);
}

/** So many days are never all in one row. */
async function openTwoWeeks(page: Page) {
  await planWeek(kitchen, await cookbook(kitchen.ctx), addDays(monday, 7));
  await startList(kitchen.ctx, addDays(monday, 10));
  await page.goto("/einkauf");
  await expect(dayButtons(page)).toHaveCount(10);
}

test("from the plan to a full bag", async ({ page }) => {
  await page.getByRole("link", { name: t.navigation.shopping }).click();
  await page.getByRole("link", { name: texts.first.action }).click();
  // One more tap is enough, without any answer.
  await page.getByRole("button", { name: t.newList.submit }).click();
  await expect(page).toHaveURL("/einkauf");
  await expect(line(page, "Lauch")).toBeVisible();
  expect((await getActiveList(kitchen.ctx))!.endDate).toBe(sunday);

  const { grams } = await itemNamed(kitchen.ctx, "Lauch");
  await line(page, "Lauch").click();
  await expect(line(page, "Lauch")).toBeChecked();
  await saved("Lauch", "bought");
  expect(await bookedOf("Lauch")).toEqual([Math.round(grams!)]);
  await expect(group(page, texts.settled).getByRole("checkbox", { name: /^Lauch/ })).toBeVisible();

  // Taken back by mistake or not, it returns to where it was.
  await line(page, "Lauch").click();
  await saved("Lauch", "needed");
  await expect(group(page, t.sections.gemuese_fruechte).getByRole("checkbox", { name: /^Lauch/ })).toBeVisible();
  expect(await bookedOf("Lauch")).toEqual([]);
});

test("a food without an amount says how much the plan needs, in the quick check as well", async ({ page }) => {
  await page.goto(`/einkauf/check?bis=${sunday}`);
  const question = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Rahm (Durchschnitt)" }) });
  await expect(question).toContainText(/Gebraucht: \d+\sg/);
  await openList(page);
  await expect(line(page, "Rahm")).toHaveAccessibleName(/^Rahm \(Durchschnitt\) Montag/);
  await expect(details(page, "Rahm")).toContainText(/^ca\.\s\d+\sg$/);
  await details(page, "Rahm").click();
  await expect(sheet(page).getByRole("listitem").first()).toHaveText(/Montag.*Kürbissuppe mit Ruchbrot/);
  await sheet(page).getByRole("button", { name: t.actions.close }).click();
  await line(page, "Rahm").click();
  await saved("Rahm (Durchschnitt)", "bought");
  expect((await itemNamed(kitchen.ctx, "Rahm (Durchschnitt)")).grams).toBeNull();
});

test("a larger package takes two taps, and can be corrected", async ({ page }) => {
  await openList(page);
  await details(page, "Kürbis").click();
  await sheet(page).getByRole("button", { name: /^1\.5.kg$/ }).click();
  await saved("Kürbis", "bought");
  expect(await bookedOf("Kürbis")).toEqual([1500]);

  await details(page, "Kürbis").click();
  await sheet(page).getByLabel(texts.grams).fill("1200");
  await sheet(page).getByRole("button", { name: texts.changeAmount }).click();
  await expect.poll(() => bookedOf("Kürbis")).toEqual([1200]);

  await details(page, "Lauch").click();
  await sheet(page).getByLabel(texts.grams).fill("viel");
  await sheet(page).getByRole("button", { name: texts.bought, exact: true }).click();
  await expect(sheet(page).getByLabel(texts.grams)).toHaveAccessibleDescription(t.errors.invalidWeight);
  await sheet(page).getByLabel(texts.grams).fill("450");
  await sheet(page).getByRole("button", { name: texts.have }).click();
  await saved("Lauch", "have");
  expect(await bookedOf("Lauch")).toEqual([]);
});

test("1.500 is one and a half kilos, as in the stock", async ({ page }) => {
  await openList(page);
  for (const [name, typed, grams] of [["Broccoli", "1.500", 1500], ["Kürbis", "1'250", 1250], ["Lauch", "1.5 kg", 1500]] as const) {
    await details(page, name).click();
    await sheet(page).getByLabel(texts.grams).fill(typed);
    await page.keyboard.press("Enter");
    await expect.poll(() => bookedOf(name)).toEqual([grams]);
  }
});

test("the server learns whether anybody has entered the amount", async ({ page }) => {
  const ticked = async (text: string) =>
    (await db`select is_assumed as "isAssumed", ticked_grams as grams from shopping_item where text = ${text} and state = 'bought'`)[0];
  await openList(page);
  await line(page, "Broccoli").click();
  await saved("Broccoli", "bought");
  await details(page, "Kürbis").click();
  await sheet(page).getByRole("button", { name: /gekauft$/ }).click();
  await saved("Kürbis", "bought");
  await details(page, "Lauch").click();
  await sheet(page).getByRole("group", { name: texts.larger }).getByRole("button").first().click();
  await saved("Lauch", "bought");
  for (const [text, isAssumed] of [["Broccoli", true], ["Kürbis", true], ["Lauch", false]] as const) {
    expect(await ticked(text), text).toMatchObject({ isAssumed });
  }

  // Entering the number that stands there says that it is right.
  const { grams } = (await ticked("Kürbis"))!;
  await details(page, "Kürbis").click();
  await expect(sheet(page).getByRole("button", { name: texts.changeAmount })).toHaveCount(0);
  await sheet(page).getByLabel(texts.grams).fill("1");
  await sheet(page).getByLabel(texts.grams).fill(String(Math.round(grams)));
  await sheet(page).getByRole("button", { name: texts.changeAmount }).click();
  await expect.poll(() => ticked("Kürbis")).toEqual({ isAssumed: false, grams });
});

test("an amount can be corrected although nothing is missing any more", async ({ page }) => {
  await openList(page);
  await line(page, "Kürbis").click();
  await saved("Kürbis", "bought");
  await db`update planned_meal set status = 'skipped'`;
  await details(page, "Kürbis").click();
  await sheet(page).getByLabel(texts.grams).fill("1200");
  await sheet(page).getByRole("button", { name: texts.changeAmount }).click();
  await expect.poll(() => bookedOf("Kürbis")).toEqual([1200]);
  await expect(line(page, "Kürbis")).toBeChecked();
  await expect(alert(page)).toHaveCount(0);
});

test("nothing moves while somebody taps, and it does as soon as the hand rests", async ({ page }) => {
  await openList(page);
  const before = await place(page, "Lauch");
  await line(page, "Broccoli").click();
  await line(page, "Kartoffel").click();
  // Also not when somebody else ticks something above.
  await tick(kitchen.ctx, "Heidelbeere");
  await page.waitForTimeout(1500);
  expect(await place(page, "Lauch")).toBe(before);
  await expect(line(page, "Broccoli")).toBeChecked();
  await expect.poll(() => place(page, "Lauch"), { timeout: 10_000 }).toBeLessThan(before - 100);
  await expect(group(page, texts.settled).getByRole("checkbox")).toHaveCount(3);
});

test("own things are written down one after the other", async ({ page }) => {
  await openList(page);
  await page.getByRole("button", { name: texts.note }).click();
  const field = page.getByRole("textbox", { name: texts.add });
  await expect(field).toBeFocused();
  for (const thing of ["Kerzen", "Pflaster", "Zahnpasta"]) {
    await page.keyboard.type(thing);
    await page.keyboard.press("Enter");
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("");
    await expect(field).toBeInViewport();
  }
  await expect(group(page, texts.own).getByRole("checkbox")).toHaveText(["Kerzen", "Pflaster", "Zahnpasta"]);
  await expect.poll(async () => (await itemsOf(kitchen.ctx)).some(({ text }) => text === "Zahnpasta")).toBe(true);
  await details(page, "Pflaster").click();
  await sheet(page).getByRole("button", { name: texts.remove }).click();
  await expect.poll(async () => (await itemsOf(kitchen.ctx)).filter(({ origin }) => origin === "manual").map(({ text }) => text)).toEqual(["Kerzen", "Zahnpasta"]);
});

test("the keyboard stays where it was after a tick", async ({ page }) => {
  await openList(page);
  await line(page, "Broccoli").focus();
  await page.keyboard.press("Space");
  await expect(line(page, "Broccoli")).toBeChecked();
  await expect(group(page, texts.settled)).toBeVisible();
  await expect(line(page, "Champignon")).toBeFocused();
});

test.describe("the days", () => {
  const THURSDAY = ["Broccoli", "Süsskartoffel", "Lachs", "Olivenöl"];
  const lines = (page: Page) => page.locator("main").getByRole("checkbox");
  const isOnlyThursday = async (page: Page) => {
    await expect(lines(page)).toHaveCount(THURSDAY.length);
    for (const name of THURSDAY) await expect(line(page, name)).toBeVisible();
  };

  test("show only what one of them needs, and everything again after a second tap", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    await expect(dayButtons(page)).toHaveText([/Mo/, /Di/, /Mi/, /Do/, /Sa/, /So/]);
    const all = await lines(page).count();
    const amount = await details(page, "Zwiebel").textContent();
    await dayButton(page, "Donnerstag").click();
    await isOnlyThursday(page);
    await expect(dayButton(page, "Donnerstag")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(fill(texts.forDishes, { dishes: "Lachs aus dem Ofen mit Gemüse" }))).toBeVisible();
    await expect(group(page, texts.own)).toHaveCount(0);

    // The amount is still that of the whole list, as nobody buys onions for one day.
    await dayButton(page, "Montag").click();
    await expect(line(page, "Kürbis")).toBeVisible();
    await expect(line(page, "Broccoli")).toHaveCount(0);
    expect(await details(page, "Zwiebel").textContent()).toBe(amount);
    await dayButton(page, "Montag").click();
    await expect(lines(page)).toHaveCount(all);
    await expect(line(page, "Kerzen")).toBeVisible();
    await expect(page.locator("main").getByRole("button", { pressed: true })).toHaveCount(0);
  });

  test("stand on a row, up to three of them, and are counted from the fourth on", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    await expect(line(page, "Rahm")).toHaveAccessibleName(/^Rahm \(Durchschnitt\) Montag\S* .*Mittwoch\S* .*Samstag/);
    await expect(line(page, "Zwiebel")).toHaveAccessibleName(new RegExp(`^Zwiebel Montag.* Dienstag.* ${plural(texts.moreDays, 2, "de-CH")}$`));
    await expect(line(page, "Zwiebel")).toContainText("+2");
    await expect(line(page, "Kerzen")).toHaveAccessibleName("Kerzen");
  });

  test("say their date only if the list has the same day of the week twice", async ({ page }) => {
    await startList(kitchen.ctx);
    await db`update shopping_list set start_date = ${monday}`;
    await page.goto("/einkauf");
    await expect(dayButton(page, "Donnerstag")).toHaveText("DoDonnerstag");
    await expect(line(page, "Lauch")).toHaveText(/^Lauch\s*MiMittwoch/);
    // This Sunday, or the one after? The list has only one, but today comes before it.
    await expect(page.locator("main header")).toContainText(new RegExp(`bis Sonntag, ${Number(sunday.slice(-2))}\\.`));
    // From today on, up to the Sunday of the next week.
    await db`update shopping_list set start_date = ${todayInZurich()}`;
    await page.reload();
    const [thursday, wednesday] = [3, 2].map((days) => Number(addDays(monday, days).slice(-2)));
    await expect(dayButton(page, "Donnerstag")).toHaveText(new RegExp(`^Do ${thursday}Donnerstag, ${thursday}\\.\\s`));
    await expect(line(page, "Lauch")).toHaveText(new RegExp(`^Lauch\\s*Mi ${wednesday}Mittwoch, ${wednesday}\\.\\s`));
  });

  test("give way to the whole list once somebody else has ticked the last item of the chosen one", async ({ page }) => {
    await openList(page);
    await dayButton(page, "Donnerstag").click();
    await isOnlyThursday(page);
    await line(page, "Lachs").focus();
    for (const name of THURSDAY) await tick(kitchen.ctx, name);
    await expect(line(page, "Lachs")).toBeChecked({ timeout: 8000 });
    // At no moment is there nothing to see.
    await page.evaluate(() => {
      const seen = window as unknown as { fewest: number };
      seen.fewest = Infinity;
      const look = () => {
        seen.fewest = Math.min(seen.fewest, document.querySelectorAll("main [role=checkbox]").length);
        requestAnimationFrame(look);
      };
      look();
    });
    await expect(line(page, "Lauch")).toBeVisible({ timeout: 8000 });
    expect(await page.evaluate(() => (window as unknown as { fewest: number }).fewest)).toBeGreaterThan(0);
    await expect(dayButton(page, "Donnerstag")).toHaveCount(0);
    await expect(page.locator("main").getByRole("button", { pressed: true })).toHaveCount(0);
    // The keyboard goes on with the first thing that is missing.
    await expect(lines(page).first()).toBeFocused();
    // The choice does not come back with the day.
    await tick(kitchen.ctx, "Broccoli", "needed");
    await expect(dayButton(page, "Donnerstag")).toHaveAttribute("aria-pressed", "false", { timeout: 12_000 });
    await expect(line(page, "Lauch")).toBeVisible();
  });

  test("lead the keyboard to the end once somebody else has ticked the very last item", async ({ page }) => {
    await openList(page);
    await dayButton(page, "Donnerstag").focus();
    await tickAll(kitchen.ctx);
    await expect(page.getByRole("status").filter({ hasText: texts.done.title })).toBeFocused({ timeout: 12_000 });
  });

  test("a hasty tap on what has just come back ticks nothing", async ({ page }) => {
    await openList(page);
    await dayButton(page, "Donnerstag").click();
    await isOnlyThursday(page);
    for (const name of THURSDAY) await tick(kitchen.ctx, name);
    await page.waitForFunction(() => document.querySelector("[data-line] [aria-checked=false]") && document.querySelectorAll("[data-line]").length > 4, undefined, { polling: "raf", timeout: 12_000 });
    const apple = line(page, "Apfel");
    const box = (await apple.boundingBox())!;
    await page.touchscreen.tap(box.x + 60, box.y + box.height / 2);
    await page.waitForTimeout(800);
    // At once, as a ticked line would soon be gone from here.
    expect(await apple.getAttribute("aria-checked")).toBe("false");
    await page.touchscreen.tap(box.x + 60, box.y + box.height / 2);
    await expect(apple).toBeChecked();
  });

  test("begin with the first line, however far somebody has scrolled", async ({ page }) => {
    await openList(page);
    await page.evaluate(() => scrollTo(0, 700));
    await expect(dayButton(page, "Sonntag")).toBeInViewport();
    await dayButton(page, "Sonntag").click();
    const bar = (await dayButton(page, "Sonntag").boundingBox())!;
    expect((await lines(page).first().boundingBox())!.y).toBeGreaterThan(bar.y + bar.height);
    await expect(lines(page).first()).toBeInViewport();
  });

  test("give way to somebody who writes something down", async ({ page }) => {
    await openList(page);
    await dayButton(page, "Donnerstag").click();
    await page.getByRole("button", { name: texts.note }).click();
    await expect(page.getByRole("textbox", { name: texts.add })).toBeFocused();
    await expect(line(page, "Lauch")).toBeVisible();
    await page.keyboard.type("Kerzen");
    await page.keyboard.press("Enter");
    await expect(line(page, "Kerzen")).toBeVisible();
  });

  test("keep half a word that somebody has typed, out of reach until all are back", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    const field = page.getByRole("textbox", { name: texts.add });
    await field.click();
    await page.keyboard.type("Zahnpas");
    await dayButton(page, "Donnerstag").click();
    await isOnlyThursday(page);
    await expect(field).toHaveCount(0);
    await expect(group(page, texts.own)).toHaveCount(0);
    await dayButton(page, "Donnerstag").click();
    await expect(field).toHaveValue("Zahnpas");

    await dayButton(page, "Donnerstag").click();
    await expect(field).toHaveCount(0);
    await page.getByRole("button", { name: texts.note, exact: true }).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue("Zahnpas");
  });

  test("keep the keyboard among their own lines, and no gap for what is hidden", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    await dayButton(page, "Donnerstag").click();
    await isOnlyThursday(page);
    // The last one of the day, and below it only what belongs to none.
    await line(page, "Olivenöl").focus();
    await page.keyboard.press("Space");
    await expect(group(page, texts.settled)).toBeVisible({ timeout: 12_000 });
    await expect(line(page, "Lachs")).toBeFocused();
    const above = (await group(page, t.sections.fleisch_fisch).boundingBox())!;
    const basket = (await group(page, texts.settled).boundingBox())!;
    // 2.5rem, as everywhere above the basket.
    expect(Math.round(basket.y - above.y - above.height)).toBe(40);
  });
});

test("half a word stays in the field when the first department appears", async ({ page }) => {
  await openOwnOnly(page, "Kerzen");
  const field = page.getByRole("textbox", { name: texts.add });
  await field.click();
  await page.keyboard.type("Zahnpas");
  await tick(kitchen.ctx, "Lauch", "needed");
  await expect(group(page, t.sections.gemuese_fruechte)).toBeVisible({ timeout: 15_000 });
  expect(await field.inputValue()).toBe("Zahnpas");
  expect(await field.evaluate((one) => one === document.activeElement)).toBe(true);
  // The other way round, when it leaves again.
  await tick(kitchen.ctx, "Lauch");
  await expect(group(page, t.sections.gemuese_fruechte)).toHaveCount(0, { timeout: 15_000 });
  expect(await field.inputValue()).toBe("Zahnpas");
  expect(await field.evaluate((one) => one === document.activeElement)).toBe(true);
});

test.describe("on a wide screen", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("earlier lists are as narrow as the lists of the settings", async ({ page }) => {
    await startList(kitchen.ctx, sunday);
    await tick(kitchen.ctx, "Kürbis");
    await startList(kitchen.ctx, sunday);
    const widthOf = async (path: string) => {
      await page.goto(path);
      return (await page.locator("main ul").first().boundingBox())!.width;
    };
    const width = await widthOf("/einstellungen");
    expect(await widthOf("/einkauf/frueher")).toBe(width);
    expect(await widthOf((await page.locator("main li a").first().getAttribute("href"))!)).toBe(width);
  });

  test("adding, scanning and the basket stand beside the list, in reach also far down", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    await tick(kitchen.ctx, "Kürbis");
    await page.reload();
    const field = page.getByRole("textbox", { name: texts.add });
    const list = (await group(page, t.sections.gemuese_fruechte).boundingBox())!;
    for (const beside of [field, page.getByRole("link", { name: texts.scan }), group(page, texts.settled)]) {
      expect((await beside.boundingBox())!.x).toBeGreaterThan(list.x + list.width);
    }
    await page.mouse.wheel(0, 4000);
    await expect(field).toBeInViewport({ ratio: 1 });
    // What is written down while only one day is in view can be seen.
    await dayButton(page, "Donnerstag").click();
    await field.fill("Pflaster");
    await page.keyboard.press("Enter");
    await expect(line(page, "Pflaster")).toBeVisible();
    await expect(field).toBeFocused();
  });

  test("no department changes its column, whatever comes and goes", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    const vegetables = group(page, t.sections.gemuese_fruechte);
    type Places = Record<string, { x: number; y: number }>;
    const placesIn = (scope: Locator): Promise<Places> =>
      scope.locator("[data-line]").evaluateAll((lines) =>
        Object.fromEntries(lines.map((one) => [(one as HTMLElement).dataset.line!, { x: one.getBoundingClientRect().x, y: one.getBoundingClientRect().y + scrollY }])),
      );
    const start = await placesIn(page.locator("main"));
    const columns = (places: Places) => Object.fromEntries(Object.entries(places).map(([id, { x }]) => [id, x]));
    expect(new Set(Object.values(columns(start))).size).toBe(2);

    // The other person writes down so much that the columns are no longer about equally long.
    for (let count = 1; count <= 12; count++) await write(kitchen.ctx, `Zettel ${count}`);
    await expect(line(page, "Zettel 12")).toBeVisible({ timeout: 8000 });
    expect(await placesIn(page.locator("main"))).toMatchObject(start);

    const gone = Object.keys(await placesIn(vegetables));
    for (const box of await vegetables.getByRole("checkbox").all()) await box.click();
    await page.waitForTimeout(500);
    expect(await placesIn(page.locator("main"))).toMatchObject(start);
    await expect(vegetables).toHaveCount(0, { timeout: 12_000 });
    for (const id of gone) delete start[id];
    expect(columns(await placesIn(page.locator("main")))).toMatchObject(columns(start));
  });

  test("own items have the left column until there is a department, and stay on the right after it", async ({ page }) => {
    await openOwnOnly(page, "Kerzen");
    const left = (await page.getByRole("heading", { level: 1 }).boundingBox())!.x;
    const place = async (name: string) => (await group(page, name).boundingBox())!.x;
    expect(Math.abs((await place(texts.own)) - left)).toBeLessThan(24);
    await tick(kitchen.ctx, "Lauch", "needed");
    await expect(group(page, t.sections.gemuese_fruechte)).toBeVisible({ timeout: 15_000 });
    const right = await place(texts.own);
    expect(right).toBeGreaterThan((await place(t.sections.gemuese_fruechte)) + 200);
    await tick(kitchen.ctx, "Lauch");
    await expect(group(page, t.sections.gemuese_fruechte)).toHaveCount(0, { timeout: 15_000 });
    expect(await place(texts.own)).toBe(right);
  });

  test("the last day and a new list stay at the side, above the basket", async ({ page }) => {
    await openList(page);
    await tick(kitchen.ctx, "Kürbis");
    await page.reload();
    const inOrder = [
      page.getByRole("link", { name: texts.scan }), page.getByRole("button", { name: texts.changeLastDay }),
      page.locator("main").getByRole("link", { name: texts.newList }), group(page, texts.settled),
    ];
    const boxes = [];
    for (const one of inOrder) {
      await expect(one).toBeInViewport();
      boxes.push((await one.boundingBox())!);
    }
    const list = (await group(page, t.sections.gemuese_fruechte).boundingBox())!;
    for (const [at, { x, y }] of boxes.entries()) {
      expect(x).toBeGreaterThan(list.x + list.width);
      if (at > 0) expect(y).toBeGreaterThan(boxes[at - 1]!.y);
    }
    // The keyboard meets them in the same order.
    await inOrder[0]!.focus();
    for (const next of inOrder.slice(1, 3)) {
      await page.keyboard.press("Tab");
      await expect(next).toBeFocused();
    }
  });

  test("the button of a new list is in reach before all questions are read", async ({ page }) => {
    await page.goto("/einkauf/check");
    const button = page.getByRole("button", { name: t.newList.submit });
    await expect(page.getByRole("heading", { name: t.newList.questions })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(500);
    await expect(button).toBeInViewport({ ratio: 1 });
    await page.mouse.wheel(0, 300);
    await expect(button).toBeInViewport({ ratio: 1 });
    // A low window needs the room for the questions.
    await page.setViewportSize({ width: 1280, height: 420 });
    await expect(button).not.toBeInViewport();
  });
});

test.describe("what stays in sight", () => {
  const isHidden = (page: Page) =>
    page.evaluate(() => {
      const focused = document.activeElement!;
      const { left, top, width, height } = focused.getBoundingClientRect();
      return [top + 4, top + height - 4].some((y) => !focused.contains(document.elementFromPoint(left + width / 2, y)));
    });
  /** Goes on with the keyboard from the first to the last one and back again. */
  const goThrough = async (page: Page, first: Locator, last: Locator) => {
    await first.focus();
    for (const [key, end] of [["Tab", last], ["Shift+Tab", first]] as const) {
      for (let step = 1; !(await end.evaluate((one) => one === document.activeElement)); step++) {
        expect(step, "The focus never comes to the end").toBeLessThan(150);
        await page.keyboard.press(key);
        expect(await isHidden(page), `${key} ${step}: ${await page.evaluate(() => document.activeElement!.outerHTML.slice(0, 90))}`).toBe(false);
      }
    }
  };
  const phone = { width: 390, height: 844 };
  const wide = { width: 1280, height: 800 };
  const addNotch = async (page: Page) =>
    (await page.context().newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34 } });

  for (const [name, viewport, hasNotch] of [["a phone", phone, false], ["a phone with a notch", phone, true], ["a wide screen", wide, false]] as const) {
    test(`does not hide the line that the keyboard is on, on ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      if (hasNotch) await addNotch(page);
      await openList(page);
      const rows = page.locator("main [data-line]");
      await goThrough(page, rows.first().getByRole("checkbox"), rows.last().getByRole("button"));
    });

    test(`does not hide an answer of the new list that the keyboard is on, on ${name}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      if (hasNotch) await addNotch(page);
      await page.goto("/einkauf/check");
      const answers = page.locator("main").getByRole("listitem").getByRole("button");
      await goThrough(page, answers.first(), page.getByRole("button", { name: t.newList.submit }));
    });
  }

  for (const view of [
    { name: "a very small phone with large text", width: 320, height: 568, text: 150 },
    { name: "a phone on its side", width: 740, height: 360, text: 100 },
    { name: "a low phone", width: 360, height: 568, text: 100 },
  ]) {
    test(`keeps the line that the keyboard is on in view above a note, on ${view.name}`, async ({ page }) => {
      await lookThrough(page, view);
      await openList(page);
      await page.route(API, (route) => route.abort());
      await line(page, "Kürbis").click();
      await expect(page.getByRole("banner").getByText(t.shopping.trouble.unreachable)).toBeVisible();
      const rows = page.locator("main [data-line]");
      await goThrough(page, rows.first().getByRole("checkbox"), rows.last().getByRole("button"));
    });
  }

  test("leaves room for the list if there are more days than fit in a row", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openTwoWeeks(page);
    const rows = page.locator("main [data-line]");
    await goThrough(page, rows.first().getByRole("checkbox"), rows.last().getByRole("button"));
    await page.evaluate(() => scrollTo(0, 900));
    await expect(dayButtons(page).first()).not.toBeInViewport();
  });

  /** Scanning and writing something down. The places where they do not stand cannot be reached either. */
  const actions = async (page: Page) => {
    const both = [page.locator("main").getByRole("link", { name: t.scan.title, exact: true }), page.getByRole("button", { name: texts.note, exact: true })];
    for (const one of both) await expect(one).toHaveCount(1);
    return both;
  };

  test("are scanning and adding also on a very small phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openList(page);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight / 2));
    for (const one of await actions(page)) await expect(one).toBeInViewport({ ratio: 1 });
  });

  for (const [name, width, height, text] of [["large text", 390, 844, 200], ["a phone on its side", 844, 390, 100]] as const) {
    test(`has no room for them with ${name}, so they stand before the list`, async ({ page }) => {
      await lookThrough(page, { name, width, height, text });
      await openList(page);
      const days = (await dayButtons(page).last().boundingBox())!;
      const heading = (await page.getByRole("heading", { name: t.sections.gemuese_fruechte }).boundingBox())!;
      for (const one of await actions(page)) {
        const box = (await one.boundingBox())!;
        expect(box.y).toBeGreaterThan(days.y + days.height);
        expect(box.y + box.height).toBeLessThan(heading.y);
      }
      await page.getByRole("button", { name: texts.note, exact: true }).click();
      await expect(page.getByRole("textbox", { name: texts.add })).toBeFocused();
    });
  }

  test("lies on nothing where a phone held sideways has no room for it", async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 390 });
    const devTools = await page.context().newCDPSession(page);
    await devTools.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47 } });
    await openList(page);
    const button = (await dayButton(page, "Montag").boundingBox())!;
    const heading = (await page.getByRole("heading", { name: t.sections.gemuese_fruechte }).boundingBox())!;
    expect(heading.y).toBeGreaterThan(button.y + button.height);
  });
});

test("two people shop at once", async ({ page, browser }) => {
  await openList(page);
  const beat = await phoneOf(browser);
  await beat.goto("/einkauf");
  await line(beat, "Lauch").click();
  await expect(line(page, "Lauch")).toBeChecked({ timeout: 8000 });
  await expect(page.getByText(new RegExp(`^${fill(texts.boughtBy, { name: "Beat", when: "" })}`))).toBeVisible();
  // The buttons of an open sheet stay what they are, or a tap would undo what somebody else has just bought.
  await details(page, "Broccoli").click();
  await line(beat, "Broccoli").click();
  await expect(page.locator("[aria-checked=true]", { hasText: "Broccoli" })).toBeAttached({ timeout: 8000 });
  await sheet(page).getByRole("button", { name: new RegExp(`${texts.bought.toLowerCase()}$`) }).click();
  await page.waitForTimeout(1000);
  expect(await bookedOf("Broccoli")).toHaveLength(1);
  // Both take the same from the shelf in the same moment.
  await Promise.all([line(page, "Kürbis").click(), line(beat, "Kürbis").click()]);
  await saved("Kürbis", "bought");
  await page.waitForTimeout(1000);
  expect(await bookedOf("Kürbis")).toHaveLength(1);
  // Somebody starts a new list meanwhile. What is ticked on the old one is not lost.
  const old = await itemNamed(kitchen.ctx, "Karotte");
  await page.route(API, (route) => (route.request().method() === "GET" ? route.abort() : route.fallback()));
  await startList(kitchen.ctx);
  await line(page, "Karotte").click();
  await expect.poll(() => bookedOf("Karotte")).toEqual([Math.round(old.grams!)]);
  await beat.context().close();
});

async function phoneOf(browser: Browser) {
  const context = await browser.newContext({ baseURL: APP_URL, locale: "de-CH", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await signIn({ page, t }, member);
  await expect(page).toHaveURL("/");
  return page;
}

test("the list is only asked for while somebody can see it", async ({ page }) => {
  await openList(page);
  await page.waitForTimeout(500);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/shopping")) asked++;
  });
  await page.waitForTimeout(6000);
  expect(asked).toBeGreaterThanOrEqual(1);
  const show = (state: string) =>
    page.evaluate((now) => {
      Object.defineProperty(document, "visibilityState", { value: now, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await show("hidden");
  asked = 0;
  await page.waitForTimeout(6000);
  expect(asked).toBe(0);
  await write(kitchen.ctx, "Kerzen");
  await show("visible");
  await expect(line(page, "Kerzen")).toBeVisible({ timeout: 2000 });
});

test.describe("with weak reception", () => {
  test("a tick whose answer is lost is booked once", async ({ page }) => {
    await openList(page);
    const sent: string[] = [];
    let lost = 2;
    await page.route(API, posts(async (route) => {
      sent.push(route.request().postDataJSON().opId);
      const answer = await route.fetch();
      await (lost-- > 0 ? route.abort() : route.fulfill({ response: answer }));
    }));
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.unreachable)).toBeVisible();
    await expect(line(page, "Kürbis")).toBeChecked();
    await expect(page.getByText(texts.trouble.unreachable)).toHaveCount(0);
    expect(sent).toHaveLength(3);
    expect(new Set(sent).size).toBe(1);
    expect(await bookedOf("Kürbis")).toHaveLength(1);
    await expect(line(page, "Kürbis")).toBeChecked();
  });

  test("ticks go on while an answer is late, and arrive in order", async ({ page }) => {
    await openList(page);
    const order: string[] = [];
    await page.route(API, posts(async (route) => {
      const { itemIds, state } = route.request().postDataJSON();
      const [item] = await db`select text from shopping_item where id = ${itemIds[0]}`;
      order.push(`${item!.text} ${state}`);
      if (order.length === 1) await new Promise((resolve) => setTimeout(resolve, 5500));
      await route.continue();
    }));
    await line(page, "Kürbis").click();
    await line(page, "Lauch").click();
    await line(page, "Lauch").click();
    await expect(page.getByText(texts.trouble.slow)).toBeVisible();
    await expect(page.getByText(plural(texts.trouble.unsaved, 3, "de-CH"))).toBeVisible();
    await expect(line(page, "Kürbis")).toBeChecked();
    await expect(line(page, "Lauch")).not.toBeChecked();
    await expect(page.getByText(texts.trouble.slow)).toHaveCount(0);
    await expect.poll(() => order).toEqual(["Kürbis bought", "Lauch bought", "Lauch needed"]);
    await saved("Lauch", "needed");
  });

  test("a tick that the server cannot take is taken back, and says so", async ({ page }) => {
    await openList(page);
    await page.route(API, posts((route) => route.fulfill({ status: 500, json: { error: "unavailable" } })));
    await line(page, "Kürbis").click();
    await expect(line(page, "Kürbis")).toBeChecked();
    await expect(alert(page)).toContainText(`Kürbis${t.errors.unavailable}`, { timeout: 10_000 });
    await expect(line(page, "Kürbis")).not.toBeChecked();
    await page.unroute(API);
    await page.getByRole("button", { name: t.actions.dismiss }).click();
    await expect(page.getByText(t.errors.unavailable)).toHaveCount(0);
    await line(page, "Kürbis").click();
    await saved("Kürbis", "bought");
  });

  test("a tick that no longer fits says why", async ({ page }) => {
    // From the start, so that no reading under way brings the news.
    await page.route(API, gets((route) => route.abort()));
    await openList(page, ["Kerzen"]);
    await db`delete from shopping_item where text = 'Kerzen'`;
    await line(page, "Kerzen").click();
    await expect(alert(page)).toContainText(`Kerzen${texts.refusals.gone}`);
    await expect(line(page, "Kerzen")).toHaveCount(0, { timeout: 8000 });
  });

  test("whoever comes second with another amount sees what is booked, and can change it", async ({ page }) => {
    await openList(page);
    await page.route(API, posts(async (route) => {
      await tick(kitchen.ctx, "Kürbis");
      const list = JSON.parse(JSON.stringify(await getActiveList(kitchen.ctx)));
      await route.fulfill({ json: { result: "rejected", reason: "already_settled", list } });
      await page.unroute(API);
    }));
    await details(page, "Kürbis").click();
    await sheet(page).getByRole("button", { name: /^2.kg$/ }).click();
    const amount = Math.round((await itemNamed(kitchen.ctx, "Kürbis")).grams!);
    await expect(alert(page)).toContainText(new RegExp(`Kürbis${fill(texts.alreadyBy, { name: "Anna", amount: `${amount}.g` })}`));
    await alert(page).getByRole("button", { name: texts.changeAmount }).click();
    await sheet(page).getByLabel(texts.grams).fill("2000");
    await sheet(page).getByRole("button", { name: texts.changeAmount }).click();
    await expect.poll(() => bookedOf("Kürbis")).toEqual([2000]);
  });

  test("whoever corrects an amount that has changed meanwhile sees what is booked, and nobody's name", async ({ page }) => {
    await openList(page);
    await tick(kitchen.ctx, "Kürbis", "bought", 2000);
    await page.reload();
    await expect(line(page, "Kürbis")).toBeChecked();
    // Somebody else corrects it, which this phone does not know of yet. The tick stays that of Anna.
    await page.route(API, posts(async (route) => {
      expect(await correct(kitchen.ctx, "Kürbis", 2000, 3000)).toEqual({ result: "applied" });
      await route.fallback();
      await page.unroute(API);
    }));
    await details(page, "Kürbis").click();
    await sheet(page).getByLabel(texts.grams).fill("2500");
    await sheet(page).getByRole("button", { name: texts.changeAmount }).click();
    await expect(alert(page)).toContainText(new RegExp(fill(texts.changedMeanwhile, { amount: "3.kg" })));
    await expect(alert(page)).not.toContainText("Anna");
    expect(await bookedOf("Kürbis")).toEqual([3000]);
    await alert(page).getByRole("button", { name: texts.changeAmount }).click();
    await expect(sheet(page).getByLabel(texts.grams)).toHaveValue("3000");
  });

  test("whoever ticks late sees nobody's name beside an amount that somebody has corrected", async ({ page }) => {
    await openList(page);
    await page.route(API, posts(async (route) => {
      await tick(kitchen.ctx, "Kürbis", "bought", 2000);
      expect(await correct(kitchen.ctx, "Kürbis", 2000, 3000)).toEqual({ result: "applied" });
      await route.fallback();
      await page.unroute(API);
    }));
    await details(page, "Kürbis").click();
    await sheet(page).getByLabel(texts.grams).fill("2500");
    await sheet(page).getByRole("button", { name: /^2\.5.kg/ }).click();
    await expect(alert(page)).toContainText(new RegExp(fill(texts.changedMeanwhile, { amount: "3.kg" })));
    await expect(alert(page)).not.toContainText("Anna");
    expect(await bookedOf("Kürbis")).toEqual([3000]);
  });

  test("what waits goes along to other pages, and is sent once there is reception", async ({ page }) => {
    await openList(page);
    await page.getByRole("link", { name: t.navigation.week }).click();
    await expect(page).toHaveURL("/");
    await page.getByRole("link", { name: t.navigation.shopping }).click();
    await expect(line(page, "Kürbis")).toBeVisible();
    await page.route(API, (route) => route.abort());
    await line(page, "Kürbis").click();
    await line(page, "Lauch").click();
    await expect(page.getByText(plural(texts.trouble.waiting, 2, "de-CH"))).toBeVisible();
    await page.getByRole("link", { name: t.navigation.recipes }).click();
    await expect(page).toHaveURL("/rezepte");
    await expect(page.getByText(plural(texts.trouble.waiting, 2, "de-CH"))).toBeVisible();
    await page.unroute(API);
    await page.getByRole("button", { name: texts.trouble.retry }).click();
    await saved("Lauch", "bought");
    await saved("Kürbis", "bought");
    await expect(page.getByText(texts.trouble.unreachable)).toHaveCount(0);
  });

  test("leaving the app with unsaved ticks asks first", async ({ page }) => {
    await openList(page);
    await page.route(API, (route) => route.abort());
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.unreachable)).toBeVisible();
    const asked = page.waitForEvent("dialog");
    void page.reload().catch(() => {});
    const dialog = await asked;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await expect(line(page, "Kürbis")).toBeChecked();
  });

  test("whoever was signed out meanwhile signs in beside it and loses nothing", async ({ page }) => {
    await openList(page);
    await db`delete from session`;
    await page.context().clearCookies({ name: /access_token/ });
    await line(page, "Kürbis").click();
    await expect(page.getByText(texts.trouble.signedOut)).toBeVisible();
    await expect(line(page, "Kürbis")).toBeChecked();
    const opening = page.waitForEvent("popup");
    await page.getByRole("link", { name: t.login.newTab }).click();
    const beside = await opening;
    await signIn({ page: beside, t });
    await expect(beside).toHaveURL("/");
    await beside.close();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await saved("Kürbis", "bought");
    await expect(page.getByText(texts.trouble.signedOut)).toHaveCount(0);
  });

  test("a tick survives that the answer with the renewed session is lost", async ({ page }) => {
    await openList(page);
    const context = page.context();
    await context.clearCookies({ name: /access_token/ });
    const before = await context.cookies();
    let lost = 1;
    await page.route(API, posts(async (route) => {
      const answer = await route.fetch();
      if (lost-- <= 0) return route.fulfill({ response: answer });
      // The browser has never seen the new cookies.
      await context.clearCookies();
      await context.addCookies(before);
      await route.abort();
    }));
    await line(page, "Kürbis").click();
    await saved("Kürbis", "bought");
    await expect(page.getByText(texts.trouble.unreachable)).toHaveCount(0);
    expect(await bookedOf("Kürbis")).toHaveLength(1);
    await expect(line(page, "Kürbis")).toBeChecked();
  });
});

/** On the Saturday before the planned week. A list from another day may not go on until its end. */
const madeAtTheWeekend = () => db`update shopping_list set created_at = ${`${addDays(monday, -2)}T08:00:00Z`} where closed_at is null`;

test("the list grows with the plan, and what is bought stays bought", async ({ page }) => {
  await startList(kitchen.ctx, addDays(sunday, -2));
  await madeAtTheWeekend();
  await page.goto("/einkauf");
  await line(page, "Zwiebel").click();
  await saved("Zwiebel", "bought");
  await expect(line(page, "Karotte")).toHaveCount(0);
  await page.getByRole("button", { name: /verlängern/ }).click();
  await expect(line(page, "Karotte")).toBeVisible();
  expect((await getActiveList(kitchen.ctx))!.endDate).toBe(sunday);
  const onions = page.getByRole("checkbox", { name: /^Zwiebel/ });
  await expect(onions).toHaveCount(2);
  await expect(onions.first()).toContainText(texts.extra);
  await expect(onions.first()).not.toBeChecked();
  await expect(onions.last()).toBeChecked();

  await page.getByRole("button", { name: texts.changeLastDay }).click();
  await sheet(page).locator("label").filter({ has: page.getByRole("radio", { name: /Donnerstag/ }) }).click();
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(line(page, "Karotte")).toHaveCount(0);
  expect((await getActiveList(kitchen.ctx))!.endDate).toBe(addDays(monday, 3));
});

test.describe("before a new list", () => {
  const say = (page: Page, food: string, answer: string) =>
    page.getByRole("group", { name: food, exact: true }).getByRole("button", { name: answer, exact: true }).click();

  test("what is still there is asked, and does not go on it", async ({ page }) => {
    await page.goto("/einkauf/check");
    await say(page, "Lauch", t.newList.enough);
    await say(page, "Kartoffel", t.newList.some);
    await page.getByLabel(t.newList.howMuch).fill("100");
    await say(page, "Apfel", t.newList.none);
    await page.getByRole("button", { name: t.newList.submit }).click();
    await expect(page).toHaveURL("/einkauf");
    await expect(line(page, "Apfel")).toBeVisible();
    await expect(line(page, "Lauch")).toHaveCount(0);
    const [stock] = await db`select grams from stock_change where food_id = ${await foodNamed("Kartoffel")} order by seq desc limit 1`;
    expect(stock!.grams).toBe(100);
    await expect(line(page, "Kartoffel")).not.toContainText("nachschauen");
  });

  test("what is needed and what was there last can be compared", async ({ page }) => {
    await page.goto("/einkauf/check");
    const question = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Kartoffel", exact: true }) });
    await expect(question).toContainText(/Gebraucht: \d+\sStück \(\d+\sg\)/);
    await expect(question).toContainText(/Zuletzt ca\. \d+\sStück \(600\sg\)/);
  });

  test("an amount can be typed as in the stock", async ({ page }) => {
    await page.goto("/einkauf/check");
    await say(page, "Kartoffel", t.newList.some);
    for (const [typed, grams] of [["1.500", 1500], ["500 g", 500], ["1,5 kg", 1500]] as const) {
      await page.getByLabel(t.newList.howMuch).fill(typed);
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await db`select grams from stock_change where food_id = ${await foodNamed("Kartoffel")} order by seq desc limit 1`)[0]!.grams).toBe(grams);
      await say(page, "Kartoffel", t.newList.some);
    }
  });

  test("an earlier last day asks less, and an answer stays", async ({ page }) => {
    await page.goto("/einkauf/check");
    await say(page, "Kürbis", t.newList.none);
    await expect(page.getByRole("group", { name: "Karotte" })).toBeAttached();
    await page.locator("label").filter({ has: page.getByRole("radio", { name: /Dienstag/ }) }).click();
    await expect(page.getByRole("group", { name: "Karotte" })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Kürbis" }).getByRole("button", { pressed: true })).toHaveText(t.newList.none);
    await page.getByRole("button", { name: t.newList.submit }).click();
    await expect(page).toHaveURL("/einkauf");
    expect((await getActiveList(kitchen.ctx))!.endDate).toBe(addDays(monday, 1));
  });

  test("an answer that could not be saved says so, and does not stand in the way", async ({ page }) => {
    await page.goto("/einkauf/check");
    await page.context().setOffline(true);
    await say(page, "Lauch", t.newList.enough);
    await expect(alert(page)).toHaveText(t.errors.unconfirmed);
    await expect(page.getByRole("group", { name: "Lauch" }).getByRole("button", { pressed: true })).toHaveCount(0);
    await page.context().setOffline(false);
    await page.getByRole("button", { name: t.newList.submit }).click();
    await expect(alert(page)).toHaveText(t.errors.unconfirmed);
    await page.getByRole("button", { name: t.newList.submit }).click();
    await expect(page).toHaveURL("/einkauf");
    await expect(line(page, "Lauch")).toBeVisible();
  });

  test("open notes move along, and the old list can be looked at", async ({ page }) => {
    await openList(page, ["Kerzen"]);
    await line(page, "Kürbis").click();
    await saved("Kürbis", "bought");
    await page.getByRole("link", { name: texts.newList }).click();
    await expect(page.getByRole("switch", { name: t.newList.carryOver })).toBeChecked();
    await page.getByRole("button", { name: t.newList.submit }).click();
    await expect(page).toHaveURL("/einkauf");
    await expect(line(page, "Kerzen")).toBeVisible();
    await expect(line(page, "Kürbis")).toHaveCount(0);
    await page.getByRole("link", { name: texts.earlier }).click();
    await expect(page.getByRole("heading", { name: texts.earlier })).toBeVisible();
    await page.locator("main li a").click();
    await expect(page.getByRole("region", { name: texts.closed.bought, exact: true })).toContainText("Kürbis");
    await expect(page.locator("main").getByRole("checkbox")).toHaveCount(0);
  });
});

test("a list for this week leads to a new one for the next", async ({ page }) => {
  await startList(kitchen.ctx, sunday);
  await madeAtTheWeekend();
  await saveMeal(kitchen.ctx, {
    type: "food", date: addDays(sunday, 3), slot: "abendessen", foodId: (await itemNamed(kitchen.ctx, "Karotte")).foodId!, gramsByPerson: { [kitchen.ctx.personId]: 300 },
  });
  await page.goto("/einkauf");
  await expect(page.getByRole("button", { name: /verlängern/ })).toHaveCount(0);
  await page.getByRole("link", { name: /^Neue Liste bis Mittwoch/ }).click();
  await expect(page).toHaveURL(`/einkauf/check?bis=${addDays(sunday, 3)}`);
});

test("a list of last week leads to a new one, and what is open comes along", async ({ page }) => {
  await startList(kitchen.ctx, addDays(sunday, -2), ["Kerzen"]);
  await db`update shopping_list set created_at = created_at - interval '7 days'`;
  await page.goto("/einkauf");
  await expect(page.getByRole("button", { name: /verlängern/ })).toHaveCount(0);
  await page.getByRole("button", { name: texts.changeLastDay }).click();
  await expect(sheet(page).getByText(/^Diese Liste reicht höchstens bis Freitag/)).toBeVisible();
  await expect(sheet(page).getByRole("radio", { name: /Sonntag/ }).last()).toBeDisabled();
  await sheet(page).getByRole("button", { name: t.actions.cancel }).click();
  await page.getByRole("link", { name: /^Neue Liste bis Sonntag/ }).click();
  await expect(page).toHaveURL(`/einkauf/check?bis=${sunday}`);
  await page.getByRole("button", { name: t.newList.submit }).click();
  await expect(line(page, "Karotte")).toBeVisible();
  await expect(line(page, "Kerzen")).toBeVisible();
  expect((await getActiveList(kitchen.ctx))!.endDate).toBe(sunday);
});

test("a page from before says why the list cannot grow any more, until somebody goes on", async ({ page }) => {
  await startList(kitchen.ctx, addDays(sunday, -2));
  await madeAtTheWeekend();
  for (const hasEnded of [false, true]) {
    if (hasEnded) await db`update shopping_list set start_date = start_date - 14, end_date = ${addDays(todayInZurich(), -1)}, created_at = ${`${addDays(monday, -2)}T08:00:00Z`}`;
    let goOn = () => {};
    const isTapped = new Promise<void>((resolve) => (goOn = resolve));
    // From the start, as the page reads the list once more as soon as it is there.
    await page.route(API, gets(async (route) => (await isTapped, route.continue())));
    await page.goto("/einkauf");
    const extend = page.getByRole("button", { name: /verlängern/ });
    await expect(extend).toBeVisible();
    await db`update shopping_list set created_at = created_at - interval '14 days'`;
    await extend.click();
    const reason = page.getByText(t.errors.newListNeeded);
    await expect(reason).toBeVisible();
    goOn();
    // The page learns with the next poll that only a new list is left.
    await expect(extend).toHaveCount(0, { timeout: 20_000 });
    await expect(reason).toBeVisible();
  }
  await page.locator("main").getByRole("link", { name: texts.newList }).first().click();
  await expect(page).toHaveURL(/check/);
});

test("an ended list says so and leads to the next one", async ({ page }) => {
  await startList(kitchen.ctx, addDays(todayInZurich(), 0));
  await db`update shopping_list set start_date = start_date - 9, end_date = end_date - 2`;
  await page.goto("/einkauf");
  await expect(page.getByRole("heading", { name: /^Diese Liste ging bis/ })).toBeVisible();
  await expect(page.getByText(texts.done.title)).toHaveCount(0);
  await page.locator("main").getByRole("link", { name: texts.newList }).first().click();
  await expect(page).toHaveURL(/check/);
});

test("the earlier lists say that they are only the last ten, once there are so many", async ({ page }) => {
  const last = page.getByText(fill(texts.closed.last, { count: "10" }));
  for (let lists = 0; lists < 10; lists++) await startList(kitchen.ctx);
  await page.goto("/einkauf/frueher");
  await expect(page.locator("main li")).toHaveCount(9);
  await expect(last).toHaveCount(0);
  for (let lists = 0; lists < 2; lists++) await startList(kitchen.ctx);
  await page.reload();
  await expect(page.locator("main li")).toHaveCount(10);
  await expect(last).toBeVisible();
});
