import { expect, type Locator, type Page, type Route, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import type { Slot } from "@/domain/meal";
import { fill } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { saveMeal } from "@/server/plan";
import { member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { chooseInMenu, openMenu } from "./meal-page";
import { createKitchen } from "./recipes";
import { cookbook, foodNamed, type RecipeName } from "./swiss-week";
import { dayOf, openDay, toggleOf } from "./week-page";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
/** Next week, so that every day of it lies ahead whenever the tests run. */
const monday = addDays(mondayOf(todayInZurich()), 7);
const weekUrl = `/?woche=${monday}`;

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let recipes: Record<RecipeName, string>;
test.beforeEach(async () => {
  kitchen = await createKitchen();
  recipes = await cookbook(kitchen.ctx);
});

const open = async (page: Page, url = weekUrl) => {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(url);
};
const day = (page: Page, name: string) => page.getByRole("region", { name });
const sheet = (page: Page) => page.getByRole("dialog");
const meal = (page: Page, name: RegExp) => page.getByRole("region").getByRole("button", { name });
const cook = (recipe: RecipeName, eaters: string[], more: { date?: string; slot?: Slot; servingsToCook?: number } = {}) =>
  saveMeal(kitchen.ctx, {
    type: "recipe", date: monday, slot: "abendessen", recipeId: recipes[recipe], eaters, guests: 0, servingsToCook: eaters.length, ...more,
  });

test("a household of one sees neither names nor who eats", async ({ page }) => {
  await db`delete from person where id <> ${kitchen.anna}`;
  await cook("magronen", [kitchen.anna]);
  await open(page);
  await openDay(page, monday);
  await expect(meal(page, /Älplermagronen/)).toHaveAccessibleName("Abendessen Älplermagronen mit Apfelmus");
  // Without a goal, the number stands alone. It is there more than once: with its unit it is heard, as that stands above in the table.
  await expect(day(page, "Montag").getByRole("definition")).toHaveText([/^(\d+) \1 kcal$/, /^(\d+)\sg( \1\sg Protein){2}$/]);
  await meal(page, /Älplermagronen/).click();
  await expect(sheet(page).getByRole("group", { name: t.plan.yours })).toBeVisible();
  await expect(sheet(page).getByText(t.plan.automatic)).toHaveCount(0);
});

test("a day says once why its figures are incomplete, and in the columns only the viewer reads the nutrients", async ({ page }) => {
  await db`update person set goals_visible = true`;
  await cook("waehe", [kitchen.anna, kitchen.beat, kitchen.mia]);
  await open(page);
  await openDay(page, monday);
  const onMonday = day(page, "Montag");
  const nutrients = onMonday.getByRole("definition").filter({ hasText: /mind\.\s\d+\sg Protein$/ }).filter({ visible: true });
  await expect(nutrients).toHaveCount(3);
  await expect(onMonday.getByText(fill(t.week.missing.one, { count: 1 }))).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(nutrients).toHaveCount(1);
  // Of the viewer, who comes first.
  await expect(onMonday.getByRole("definition").nth(1)).toHaveText((await nutrients.textContent())!);
  await expect(onMonday.getByText(fill(t.week.missing.one, { count: 1 }))).toHaveCount(1);
});

test("a recipe without servings says what is missing and where to enter it", async ({ page }) => {
  await cook("magronen", [kitchen.anna, kitchen.beat]);
  await db`update recipe set servings = null where id = ${recipes.magronen}`;
  await open(page);
  await openDay(page, monday);
  await expect(meal(page, /Älplermagronen/)).toContainText(t.week.noServings);
  await meal(page, /Älplermagronen/).click();
  await expect(sheet(page).getByText(t.plan.servingsGone)).toBeVisible();
  await expect(sheet(page).getByRole("link", { name: t.plan.enterServings })).toHaveAttribute("href", `/rezepte/${recipes.magronen}/pruefen`);
  await expect(sheet(page).getByRole("checkbox", { name: "Anna" })).toBeDisabled();
  await expect(sheet(page).getByRole("group", { name: t.plan.cook })).toHaveCount(0);
  // Moving and deleting stay possible.
  await chooseInMenu(page, t, t.plan.changeWhen);
  await expect(sheet(page).getByRole("radio", { name: /Dienstag/ })).toBeEnabled();
  await openMenu(page, t);
  await expect(page.getByRole("menuitem", { name: t.plan.remove })).toBeEnabled();
});

test("a day that is over tells what was eaten, and not what is planned", async ({ page }) => {
  const yesterday = addDays(todayInZurich(), -1);
  await cook("magronen", [kitchen.anna], { date: yesterday });
  await cook("curry", [kitchen.anna], { date: monday });
  await open(page, `/?woche=${yesterday}`);
  await openDay(page, yesterday);
  const total = (words: string) => page.getByRole("heading", { level: 3, name: words, exact: true });
  await expect(total("Gegessen")).toBeVisible();
  await page.goto(weekUrl);
  await openDay(page, monday);
  await expect(total("Geplant")).toBeVisible();
  await expect(total("Gegessen")).toHaveCount(0);
});

test("an archived recipe stays in the plan and can still be changed", async ({ page }) => {
  await cook("magronen", [kitchen.anna, kitchen.beat]);
  await db`update recipe set archived_at = now() where id = ${recipes.magronen}`;
  await open(page);
  await openDay(page, monday);
  await meal(page, /Älplermagronen/).click();
  await sheet(page).getByRole("button", { name: t.plan.moreGuests }).click();
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(meal(page, /Älplermagronen/)).toContainText("1 Gast");
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: /Älplermagronen/ })).toHaveCount(0);
});

test("another recipe takes the planned leftovers along, and says so before", async ({ page }) => {
  const dish = await cook("magronen", [kitchen.anna, kitchen.beat], { servingsToCook: 4 });
  await saveMeal(kitchen.ctx, { type: "leftover", date: addDays(monday, 1), slot: "mittagessen", sourceMealId: dish, shares: { [kitchen.anna]: 2500 } });
  await open(page);
  await openDay(page, monday);
  await day(page, "Montag").getByRole("button", { name: /Älplermagronen/ }).click();
  await chooseInMenu(page, t, t.plan.chooseAgain);
  // It can only become another dish.
  await expect(sheet(page).getByRole("button", { name: t.plan.note, exact: true })).toHaveCount(0);
  await sheet(page).getByRole("button", { name: /Kürbissuppe/ }).click();
  await expect(sheet(page).getByText(fill(t.plan.leftoversFollow, { when: "Dienstag, Mittagessen" }))).toBeVisible();
  await expect(sheet(page).getByRole("group", { name: t.plan.cook })).toContainText("4");
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await openDay(page, addDays(monday, 1));
  await expect(day(page, "Dienstag").getByRole("button", { name: /Kürbissuppe/ })).toContainText("Rest vom Montag");
});

test("coming back after a while shows what others have planned, and keeps an open form", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await sheet(page).getByRole("button", { name: t.plan.note, exact: true }).click();
  await sheet(page).getByLabel(t.plan.noteText).fill("Fondue bei Oma");
  await cook("curry", [kitchen.beat], { date: addDays(monday, 2) });
  const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const onWednesday = page.locator("section", { hasText: "Mittwoch" });
  await comeBack();
  await page.clock.fastForward("02:00");
  await comeBack();
  await expect(onWednesday).toContainText("Pouletcurry");
  await expect(sheet(page).getByLabel(t.plan.noteText)).toHaveValue("Fondue bei Oma");
});

test("without a connection, the recipes can be loaded again", async ({ page }) => {
  await open(page);
  await page.route("**/plan/auswahl*", (route) => route.abort());
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.plan.choicesFailed);
  await page.unroute("**/plan/auswahl*");
  await sheet(page).getByRole("button", { name: t.plan.tryAgain }).click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
});

test("recipes that do not come can be loaded again after ten seconds", async ({ page }) => {
  await open(page);
  const asked: Route[] = [];
  await page.route("**/plan/auswahl*", (route) => void asked.push(route));
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.plan.choicesFailed, { timeout: 12_000 });
  await sheet(page).getByRole("button", { name: t.plan.tryAgain }).click();
  // Something happens at once, and not only with the answer.
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  await expect.poll(() => asked.length).toBe(2);
  await asked[1]!.continue();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
});

test("the focus stays on the day when its meal is gone", async ({ page }) => {
  await cook("magronen", [kitchen.anna]);
  await open(page);
  await openDay(page, monday);
  await meal(page, /Älplermagronen/).click();
  await chooseInMenu(page, t, t.plan.remove);
  await page.getByRole("alertdialog").getByRole("button", { name: t.plan.remove }).click();
  await expect(meal(page, /Älplermagronen/)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Älplermagronen" })).toBeVisible();
  await expect(page.getByRole("button", { name: fill(t.week.add, { day: "Montag" }) })).toBeFocused();
});

test("the keyboard of a phone covers neither the results nor the button", async ({ page }) => {
  await open(page);
  await day(page, "Montag").getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
  await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  // As on an iPhone, where only the visual viewport gets smaller.
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "height", { value: innerHeight - 336 });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  const edge = 844 - 336;
  const bottomOf = (name: string | RegExp) =>
    sheet(page).getByRole("button", { name }).first().evaluate((element) => element.getBoundingClientRect().bottom);
  await expect.poll(() => bottomOf(t.plan.note)).toBeLessThanOrEqual(edge);
  await sheet(page).getByRole("searchbox").fill("suppe");
  await expect(sheet(page).getByRole("button", { name: /Curry/i })).toHaveCount(0);
  expect(await bottomOf(/Kürbissuppe/)).toBeLessThanOrEqual(edge);
  await sheet(page).getByRole("button", { name: /Kürbissuppe/ }).click();
  await expect.poll(() => bottomOf(t.plan.submit)).toBeLessThanOrEqual(edge);
});

test("a week with sixty meals stays small", async ({ page }) => {
  const { anna, beat, mia, ctx } = kitchen;
  const names = Object.keys(recipes).filter((name) => name !== "schnitten") as RecipeName[];
  const banana = await foodNamed("Banane");
  for (let i = 0; i < 60; i++) {
    const place = { date: addDays(monday, i % 7), slot: (["fruehstueck", "mittagessen", "snack", "abendessen"] as const)[i % 4]! };
    if (i % 5 === 0) await saveMeal(ctx, { ...place, type: "food", foodId: banana, gramsByPerson: { [anna]: 120, [mia]: 90 } });
    else await cook(names[i % names.length]!, [anna, beat, mia], place);
  }
  await open(page);
  // The columns show all of them at once.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("region").getByRole("button", { name: /Banane/ })).toHaveCount(12);
  const response = await page.request.get(weekUrl, { headers: { "Accept-Language": "fr-CH" } });
  // Of the page itself, before it is compressed to about a seventh. French is the longest.
  expect((await response.body()).length).toBeLessThan(260_000);
});

test.describe("the bands of the days", () => {
  const today = todayInZurich();
  const thisMonday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, weekday) => addDays(thisMonday, weekday));
  /** Of this week. */
  const other = week.find((date) => date !== today)!;
  const dish = (page: Page, date: string) => dayOf(page, date).getByRole("button", { name: /Älplermagronen/ });
  /** Which days of this week are open. */
  const expectOpen = async (page: Page, open: string[]) => {
    for (const date of week) await expect(toggleOf(page, date), date).toHaveAttribute("aria-expanded", String(open.includes(date)));
  };

  test("today is open, another day takes its place with a tap, and its name closes it", async ({ page }) => {
    for (const date of week) await cook("magronen", [kitchen.anna], { date });
    await open(page, "/");
    await expectOpen(page, [today]);
    await expect(dish(page, today)).toBeVisible();
    // The plate is white on every day.
    await expect(dish(page, today).locator(".bg-plate")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.getByRole("region").getByRole("button", { name: /Älplermagronen/ })).toHaveCount(1);
    // Anywhere on it.
    await dayOf(page, other).tap();
    await expectOpen(page, [other]);
    await expect(dish(page, other)).toBeVisible();
    await expect(dish(page, today)).toHaveCount(0);
    await toggleOf(page, other).tap();
    await expectOpen(page, []);
    await expect(page.getByRole("region").getByRole("button", { name: /Älplermagronen/ })).toHaveCount(0);
    // In another week, no day is today.
    await cook("magronen", [kitchen.anna]);
    await page.goto(weekUrl);
    await expect(toggleOf(page, monday)).toHaveAttribute("aria-expanded", "false");
    // On the plate as well, where the thumb is.
    const { x, y, width, height } = (await dayOf(page, monday).boundingBox())!;
    await page.touchscreen.tap(x + width - 12, y + height / 2);
    await expect(toggleOf(page, monday)).toHaveAttribute("aria-expanded", "true");
  });

  test("every dish of today can be cooked with one tap, and only the main dish has the filled button", async ({ page }) => {
    await cook("curry", [kitchen.anna], { date: today, slot: "mittagessen" });
    await cook("magronen", [kitchen.anna], { date: today });
    await open(page, "/");
    const links = dayOf(page, today).getByRole("link", { name: /kochen/ });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(links).toHaveCount(2);
      const looks = await links.evaluateAll((all) => all.map((link) => [link.getAttribute("aria-label"), getComputedStyle(link).backgroundColor !== "rgba(0, 0, 0, 0)"]));
      expect(Object.fromEntries(looks)).toEqual({
        [fill(t.cooking.of, { title: "Älplermagronen mit Apfelmus" })]: true, [fill(t.cooking.of, { title: "Pouletcurry mit Kokosmilch" })]: false,
      });
    }
    await links.filter({ visible: true }).and(page.getByRole("link", { name: /Pouletcurry/ })).click();
    await expect(page).toHaveURL(/\/plan\/[\w-]+\/kochen/);
    await expect(page.getByRole("heading", { name: /Pouletcurry/ }).first()).toBeVisible();
  });

  test("a closed day still says what there is, and its keyboard focus stays when it opens", async ({ page }) => {
    await cook("curry", [kitchen.anna, kitchen.beat]);
    await cook("muesli", [kitchen.mia], { slot: "fruehstueck" });
    await cook("magronen", [kitchen.anna], { date: addDays(monday, 1), slot: "mittagessen" });
    await open(page);
    await expect(toggleOf(page, monday)).toHaveAccessibleName(/^Montag/);
    await expect(toggleOf(page, monday)).toHaveAccessibleDescription("Pouletcurry mit Kokosmilch morgens Birchermüesli mit Beeren");
    await expect(toggleOf(page, addDays(monday, 1))).toHaveAccessibleDescription("Älplermagronen mit Apfelmus mittags, Anna");
    await toggleOf(page, monday).press("Enter");
    await expect(toggleOf(page, monday)).toHaveAttribute("aria-expanded", "true");
    await expect(toggleOf(page, monday)).toBeFocused();
    await expect(meal(page, /Birchermüesli/)).toBeVisible();
  });

  test("the open day is still open after a visit to the list", async ({ page }) => {
    for (const date of week) await cook("magronen", [kitchen.anna], { date });
    await open(page, "/");
    await openDay(page, other);
    await page.getByRole("link", { name: t.navigation.shopping, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: t.shopping.title })).toBeVisible();
    await page.getByRole("link", { name: t.navigation.week, exact: true }).click();
    await expectOpen(page, [other]);
    // Somebody who loads the app again starts with today.
    await page.reload();
    await expectOpen(page, [today]);
  });

  test("whoever signs in next on the same phone does not find the day that somebody else has opened", async ({ page }) => {
    for (const date of week) await cook("magronen", [kitchen.anna, kitchen.beat], { date });
    await open(page, "/");
    await openDay(page, other);
    // All of it without loading the app again.
    await page.evaluate(() => Object.assign(window, { isSameApp: true }));
    await page.getByRole("link", { name: t.navigation.settings }).click();
    await page.getByRole("button", { name: t.actions.signOut }).click();
    await expect(page).toHaveURL("/login");
    await page.getByLabel(t.fields.email).fill(member.email);
    await page.getByLabel(t.fields.password, { exact: true }).fill(member.password);
    await page.getByRole("button", { name: t.login.submit }).click();
    await expect(page).toHaveURL("/");
    expect(await page.evaluate(() => "isSameApp" in window)).toBe(true);
    await expectOpen(page, [today]);
  });

  test("an empty day opens the choice with one tap, and what is planned there opens it", async ({ page }) => {
    await cook("curry", [kitchen.anna]);
    await open(page);
    await dayOf(page, addDays(monday, 1)).tap();
    await sheet(page).getByRole("button", { name: /Älplermagronen/ }).click();
    await sheet(page).getByRole("button", { name: t.plan.submit }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(toggleOf(page, addDays(monday, 1))).toHaveAttribute("aria-expanded", "true");
    await expect(dish(page, addDays(monday, 1))).toBeVisible();
    await expect(page.getByRole("button", { name: fill(t.week.add, { day: "Dienstag" }) })).toBeFocused();
  });

  test("what is planned on an empty day opens it in one go, while another day is open", async ({ page }) => {
    const tuesday = addDays(monday, 1);
    await cook("curry", [kitchen.anna]);
    await open(page);
    await openDay(page, monday);
    await dayOf(page, tuesday).tap();
    await sheet(page).getByRole("button", { name: /Älplermagronen/ }).click();
    // Which day is open, after every change of the page.
    await page.evaluate(() => {
      const opened: string[] = [];
      const look = () => {
        const now = [...document.querySelectorAll("[data-week] section:has([aria-expanded=true])")].map((day) => (day as HTMLElement).dataset.day).join();
        if (opened.at(-1) !== now) opened.push(now);
      };
      look();
      new MutationObserver(look).observe(document.querySelector("[data-week]")!, { subtree: true, childList: true, attributes: true });
      Object.assign(window, { opened });
    });
    await sheet(page).getByRole("button", { name: t.plan.submit }).click();
    await expect(dish(page, tuesday)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(["0", "1"]);
  });

  test("an empty day that is over only has its name, and can still be filled in", async ({ page }) => {
    const lastMonday = addDays(thisMonday, -7);
    await open(page, `/?woche=${lastMonday}`);
    const add = page.getByRole("button", { name: fill(t.week.add, { day: "Montag" }) });
    await expect(toggleOf(page, lastMonday)).toHaveAttribute("aria-expanded", "false");
    // There is nothing that could describe it.
    await expect(toggleOf(page, lastMonday)).not.toHaveAttribute("aria-describedby");
    await expect(add).toHaveCount(0);
    await dayOf(page, lastMonday).tap();
    await add.click();
    await expect(sheet(page).getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
  });

  test("on a wide screen all seven days show their meals, and nothing has to be opened", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const date of week) await cook("magronen", [kitchen.anna], { date });
    await open(page, "/");
    for (const date of week) {
      await expect(dish(page, date)).toBeVisible();
      await expect(toggleOf(page, date)).toHaveCount(0);
    }
    await expect(page.getByRole("button", { name: /^Mahlzeit am .* planen$/ })).toHaveCount(7);
    const widths = await Promise.all(week.map(async (date) => (await dayOf(page, date).boundingBox())!.width));
    const ratio = widths[week.indexOf(today)]! / widths[week.indexOf(other)]!;
    expect(ratio).toBeGreaterThanOrEqual(1.95);
    expect(ratio).toBeLessThanOrEqual(2.85);
  });

  test("in the columns nothing opens, so nothing makes the next click wait", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await page.getByRole("button", { name: fill(t.week.add, { day: "Dienstag" }) }).click();
    await sheet(page).getByRole("button", { name: /Älplermagronen/ }).click();
    await page.evaluate(() => {
      const day = document.querySelector("[data-week] section")!;
      const look = () => {
        const isPaused = (element: Element) => getComputedStyle(element).pointerEvents === "none";
        // Behind an open sheet, the whole page is.
        if (isPaused(day) && !isPaused(document.body)) Object.assign(window, { hasWaited: true });
        requestAnimationFrame(look);
      };
      look();
    });
    await sheet(page).getByRole("button", { name: t.plan.submit }).click();
    await expect(dish(page, addDays(monday, 1))).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => "hasWaited" in window)).toBe(false);
  });

  test("at midnight the new day opens, and the old one closes as past", async ({ page }) => {
    await page.clock.install();
    const [wednesday, thursday] = [addDays(monday, 2), addDays(monday, 3)];
    for (const date of [wednesday, thursday]) await cook("magronen", [kitchen.anna], { date });
    // The server says what day it is.
    let now = wednesday;
    await page.route("**/plan/woche*", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), today: now } });
    });
    await open(page);
    await page.waitForLoadState("networkidle");
    const minute = () => page.clock.fastForward(61_000);
    await minute();
    await expect(toggleOf(page, wednesday)).toHaveAttribute("aria-expanded", "true");
    await expect(dayOf(page, wednesday).getByRole("link", { name: fill(t.cooking.of, { title: "Älplermagronen mit Apfelmus" }) })).toBeVisible();
    // Whatever was opened the day before does not count any more.
    await openDay(page, thursday);
    await openDay(page, wednesday);
    now = thursday;
    await minute();
    await expect(toggleOf(page, thursday)).toHaveAttribute("aria-expanded", "true");
    await expect(dayOf(page, thursday)).toHaveAttribute("data-today", "true");
    await expect(toggleOf(page, wednesday)).toHaveAttribute("aria-expanded", "false");
    await expect(dayOf(page, wednesday)).not.toHaveAttribute("data-today");
    await expect(toggleOf(page, wednesday)).toHaveAccessibleDescription(`Älplermagronen mit Apfelmus ${t.week.eaten}`);
  });

  test("a second, hasty tap on a closed day neither opens anything else nor closes it", async ({ page }) => {
    for (const date of week) await cook("magronen", [kitchen.anna], { date });
    await open(page, "/");
    for (const pause of [80, 150, 250, 400]) {
      for (const date of [other, ...week.toReversed()]) {
        if ((await toggleOf(page, date).getAttribute("aria-expanded")) === "true") continue;
        await test.step(`${date}, ${pause} ms between the taps`, async () => {
          // Early in the week, no day is short yet, and the last one can begin behind the navigation.
          await dayOf(page, date).evaluate((day) => day.scrollIntoView({ block: "center", behavior: "instant" }));
          const { x, y, height } = (await dayOf(page, date).boundingBox())!;
          await page.touchscreen.tap(x + 60, y + height / 2);
          await page.waitForTimeout(pause);
          await page.touchscreen.tap(x + 60, y + height / 2);
          await page.waitForTimeout(600);
          await expectOpen(page, [date]);
          await expect(sheet(page)).toHaveCount(0);
          await expect(page).toHaveURL("/");
        });
      }
    }
  });
});

for (const locale of LOCALES) {
  test.describe(locale, () => {
    test.use({ locale });

    test("the bar at the top has room for the week, also for one in two months", async ({ page }) => {
      const t = messages[locale];
      await page.setViewportSize({ width: 1024, height: 768 });
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      // From September to October, the longest there is.
      await page.goto("/?woche=2027-09-27");
      const header = page.locator("[data-week] > header");
      const boxOf = async (part: Locator) => (await part.boundingBox())!;
      const places = await boxOf(page.getByRole("navigation", { name: t.navigation.label }).getByRole("link").last());
      const [steps, title] = [await boxOf(header.getByRole("navigation")), await boxOf(header.getByRole("heading", { level: 1 }))];
      expect(steps.x).toBeGreaterThan(places.x + places.width);
      // Beside it lies the way to the settings.
      const settings = await boxOf(page.getByRole("banner").getByRole("link", { name: t.navigation.settings }));
      expect(steps.x + steps.width).toBeLessThan(settings.x);
      // The name of the week and its days are one line each.
      expect(title.height).toBeLessThan(50);
    });

    test("the way back to today is as wide as a finger", async ({ page }) => {
      const t = messages[locale];
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(weekUrl);
        const { width: ofLink, height } = (await page.getByRole("link", { name: t.week.today, exact: true }).boundingBox())!;
        expect(Math.min(ofLink, height), `${width} px`).toBeGreaterThanOrEqual(44);
      }
    });
  });
}
