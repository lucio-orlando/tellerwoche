import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays, dateOf, mondayOf, todayInZurich } from "@/domain/dates";
import { fill, formatDate } from "@/i18n/format";
import { messages } from "@/messages";
import { member } from "./app";
import { db } from "./db";
import { createHousehold, signIn, signOut } from "./household";
import { isInside, lookThrough, VIEWS } from "./views";
import { everyDay, storedOf, weighed } from "./weights";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const PATH = "/einstellungen/gewicht";
const today = todayInZurich();

let people: Awaited<ReturnType<typeof createHousehold>>;
test.beforeEach(async () => {
  people = await createHousehold();
});

async function arrive(page: Page, login = member) {
  await signIn({ page, t }, login);
  await expect(page).toHaveURL("/");
  await page.goto(PATH);
  await expect(page.getByRole("heading", { level: 1, name: t.weight.title })).toBeVisible();
}

const field = (page: Page) => page.locator("main").getByLabel(t.weight.field);
const save = (page: Page) => page.locator("main").getByRole("button", { name: t.actions.save });
const undo = (page: Page) => page.getByRole("button", { name: t.weight.undo });
const sheet = (page: Page) => page.getByRole("dialog");
const entries = (page: Page) => page.getByRole("region", { name: t.weight.entries }).getByRole("listitem");
const chart = (page: Page) => page.getByRole("img");
const entry = (page: Page, daysAgo: number) => {
  const day = addDays(today, -daysAgo);
  const year = day.slice(0, 4) === today.slice(0, 4) ? undefined : ("numeric" as const);
  // Names are compared with plain spaces.
  const date = formatDate(dateOf(day), "de-CH", { day: "numeric", month: "long", year }).replaceAll("\u00a0", " ");
  return page.getByRole("button", { name: new RegExp(`, ${date} [\\d.]+ kg ändern$`) });
};

async function enter(page: Page, typed: string) {
  await field(page).fill(typed);
  await save(page).click();
}

/** Whether nothing lies above any of its edges. Not at the corners, as these are round and belong to what is behind. */
const isUncovered = (target: Locator) =>
  target.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const edges = [[left + 2, y], [right - 2, y], [x, top + 2], [x, bottom - 2]] as const;
    return edges.map(([x, y]) => document.elementFromPoint(x, y)).every((found) => found !== null && element.contains(found));
  });

/** The server gets every change, but nobody hears of that. */
const loseAnswers = (page: Page) =>
  page.route("**/*", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
  });
const cutConnection = (page: Page) =>
  page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));

test("the settings and the goals lead to it", async ({ page }) => {
  await signIn({ page, t }, member);
  await expect(page).toHaveURL("/");
  for (const from of ["/einstellungen", "/einstellungen/ziele"]) {
    await page.goto(from);
    const link = page.locator("main").getByRole("link", { name: t.weight.title });
    await link.scrollIntoViewIfNeeded();
    if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/link-${from.split("/").at(-1)}.png` });
    await link.click();
    await expect(page).toHaveURL(PATH);
    await expect(page.getByRole("heading", { level: 1, name: t.weight.title })).toBeVisible();
  }
});

test("a weight is entered, replaced and taken back", async ({ page }) => {
  await arrive(page);
  await expect(page.getByText(`${t.weight.needed} Es fehlen noch 3 Messungen.`)).toBeVisible();
  await expect(chart(page)).toHaveCount(0);
  await enter(page, "72,4");
  await expect(undo(page)).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: /^Gespeichert: .*, 72\.4 kg/ })).toBeVisible();
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toHaveAccessibleDescription(fill(t.weight.replaces, { weight: "72.4" }));
  await expect(page.getByText("Es fehlen noch 2 Messungen.")).toBeVisible();
  expect(await storedOf(people.beat)).toEqual([[today, 72.4]]);
  // Without any entry, the focus is at the top of what is about the weight.
  await undo(page).click();
  await expect(entries(page)).toHaveCount(0);
  await expect(page.locator("#weights")).toBeFocused();
  await enter(page, "72.4");
  await expect(undo(page)).toBeFocused();
  await field(page).fill("73");
  await field(page).press("Enter");
  await expect(entry(page, 0)).toContainText("73.0 kg");
  await expect(entries(page)).toHaveCount(1);
  await undo(page).click();
  await expect(page.getByText(t.weight.undone)).toBeVisible();
  await expect(entry(page, 0)).toContainText("72.4 kg");
  await expect(entry(page, 0)).toBeFocused();
  expect(await storedOf(people.beat)).toEqual([[today, 72.4]]);
  // The same once more changes nothing, so there is nothing to take back.
  await enter(page, "72.4");
  await expect(page.getByText(/^Gespeichert: /)).toBeVisible();
  await expect(undo(page)).toHaveCount(0);
});

test("a wrong number stays in the field, with an example", async ({ page }) => {
  await arrive(page);
  for (const typed of ["", "724", "7.2", "72.45", "viel"]) {
    await enter(page, typed);
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveAccessibleDescription(new RegExp(t.errors.invalidOwnWeight));
    await expect(field(page)).toHaveValue(typed);
    await field(page).press("End");
    await field(page).pressSequentially("1");
    await expect(field(page)).not.toHaveAttribute("aria-invalid");
  }
  expect(await storedOf(people.beat)).toEqual([]);
});

test("an earlier day can be chosen, but none that is still to come", async ({ page }) => {
  await arrive(page);
  await page.getByRole("button", { name: t.weight.otherDay }).click();
  await page.getByRole("button", { name: t.plan.laterDays }).click();
  for (const radio of await page.getByRole("group", { name: t.plan.day }).getByRole("radio").all()) await expect(radio).toBeDisabled();
  for (const _ of ["this week", "last week"]) await page.getByRole("button", { name: t.plan.earlierDays }).click();
  const lastMonday = addDays(mondayOf(today), -7);
  await page.getByRole("group", { name: t.plan.day }).locator("label").first().click();
  await enter(page, "71.9");
  await expect(undo(page)).toBeVisible();
  expect(await storedOf(people.beat)).toEqual([[lastMonday, 71.9]]);
  // The next one is for today again.
  await expect(page.getByText(/^Heute, /)).toBeVisible();
  await enter(page, "72");
  await expect(entries(page)).toHaveCount(2);
  expect(await storedOf(people.beat)).toEqual([[today, 72], [lastMonday, 71.9]]);
});

test("an entry is corrected and deleted, and both can be taken back", async ({ page }) => {
  await weighed(people.beat, { 0: 72, 1: 73 });
  await arrive(page);
  await entry(page, 1).click();
  await expect(sheet(page).getByLabel(t.weight.field)).toHaveValue("73.0");
  await sheet(page).getByLabel(t.weight.field).fill("71,5");
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(undo(page)).toBeFocused();
  await expect(entry(page, 1)).toContainText("71.5 kg");
  await undo(page).click();
  await expect(entry(page, 1)).toContainText("73.0 kg");

  for (const daysAgo of [0, 1]) {
    await entry(page, daysAgo).click();
    await sheet(page).getByRole("button", { name: t.weight.remove }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(entry(page, daysAgo)).toHaveCount(0);
  }
  // Without any entry left, the page is as at the beginning.
  await expect(page.getByRole("region", { name: t.weight.entries })).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.weight.removeAll })).toHaveCount(0);
  await undo(page).click();
  await expect(entry(page, 1)).toContainText("73.0 kg");
  expect(await storedOf(people.beat)).toEqual([[addDays(today, -1), 73]]);
  // The sheet has left nothing behind for the back button.
  await expect.poll(() => page.evaluate(() => "sheet" in (history.state ?? {}))).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("a newer weight from another phone is not replaced before somebody has seen it", async ({ page }) => {
  await weighed(people.beat, { 0: 72, 1: 71 });
  await arrive(page);
  await db`update weight set grams = grams + 800`;
  await enter(page, "72.4");
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.weightChanged);
  await expect(page.locator("main").getByRole("alert")).toBeFocused();
  await expect(field(page)).toHaveValue("72.4");
  await expect(field(page)).toHaveAccessibleDescription(fill(t.weight.replaces, { weight: "72.8" }));
  expect((await storedOf(people.beat))[0]).toEqual([today, 72.8]);
  await save(page).click();
  await expect(undo(page)).toBeVisible();
  await undo(page).click();
  await expect(entry(page, 0)).toContainText("72.8 kg");

  await entry(page, 1).click();
  await db`update weight set grams = grams + 100`;
  const remove = sheet(page).getByRole("button", { name: t.weight.remove });
  await remove.click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.weightChanged);
  await expect(sheet(page).getByLabel(t.weight.field)).toHaveAccessibleDescription(fill(t.weight.replaces, { weight: "71.9" }));
  expect(await storedOf(people.beat)).toHaveLength(2);
  await remove.click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await storedOf(people.beat)).toHaveLength(1);
});

test("taking back leaves alone what another phone has changed since", async ({ page }) => {
  await arrive(page);
  await enter(page, "72");
  await expect(undo(page)).toBeVisible();
  await db`update weight set grams = 74000`;
  await undo(page).click();
  await expect(page.getByText(t.weight.undoTooLate)).toBeVisible();
  await expect(entry(page, 0)).toContainText("74.0 kg");
});

test("the average, its change and the chart follow the entries", async ({ page }) => {
  await weighed(people.beat, { 0: 72, 2: 72.2, 3: 72.4, 7: 72.4, 8: 72.6, 9: 72.5, 60: 75 });
  await arrive(page);
  const average = page.getByRole("region", { name: t.weight.average });
  await expect(average).toContainText("72.2 kg");
  await expect(average).toContainText("0.3 kg weniger als vor einer Woche");
  await expect(chart(page)).toHaveAccessibleName(/^6 Messungen vom .* bis .*, zwischen 72\.0 und 72\.6 kg\. Der 7-Tage-Durchschnitt liegt am \d+\.\s\S+ bei 72\.5 kg und am \d+\.\s\S+ bei 72\.2 kg\.$/);
  await page.getByRole("radio", { name: t.weight.periods.quarter }).check({ force: true });
  await expect(chart(page)).toHaveAccessibleName(/^7 Messungen .* zwischen 72\.0 und 75\.0 kg/);
  // Going up is told in the same way.
  await enter(page, "76");
  await expect(average).toContainText("1.0 kg mehr als vor einer Woche");
  const colourOf = (text: string) => average.getByText(text).evaluate((element) => getComputedStyle(element).color);
  const up = await colourOf("mehr als");
  await undo(page).click();
  await expect(average).toContainText("weniger als");
  expect(await colourOf("weniger als")).toBe(up);
});

test("an answer that never comes keeps nobody waiting, and what stood there is not forgotten", async ({ page }) => {
  await weighed(people.beat, { 0: 72 });
  await arrive(page);
  await loseAnswers(page);
  await enter(page, "73.5");
  await expect(page.locator("main").getByRole("button", { name: t.plan.pending })).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.unconfirmed, { timeout: 15_000 });
  await expect(page.locator("main").getByRole("alert")).toBeFocused();
  await expect(field(page)).toHaveValue("73.5");
  // The page has asked again, and shows that it is there.
  await expect(entry(page, 0)).toContainText("73.5 kg");
  await page.unroute("**/*");
  await save(page).click();
  await expect(undo(page)).toBeVisible();
  await undo(page).click();
  await expect(entry(page, 0)).toContainText("72.0 kg");
});

test("without a connection, nothing that was typed is lost, in the sheet and in the note as well", async ({ page }) => {
  await weighed(people.beat, { 0: 72 });
  await arrive(page);
  await entry(page, 0).click();
  await sheet(page).getByLabel(t.weight.field).fill("71");
  await cutConnection(page);
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(sheet(page).getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await expect(sheet(page).getByLabel(t.weight.field)).toHaveValue("71");
  await page.unroute("**/*");
  await sheet(page).getByRole("button", { name: t.actions.save }).click();
  await expect(sheet(page)).toHaveCount(0);
  await cutConnection(page);
  await undo(page).click();
  await expect(page.getByText(t.weight.undoUnconfirmed)).toBeVisible();
  await page.unroute("**/*");
  await undo(page).click();
  await expect(entry(page, 0)).toContainText("72.0 kg");

  await cutConnection(page);
  await page.getByRole("button", { name: t.weight.removeAll }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.weight.removeAll }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.unconfirmed);
  expect(await storedOf(people.beat)).toHaveLength(1);
});

test("all entries are deleted after one question, and nothing brings them back", async ({ page }) => {
  await weighed(people.beat, everyDay(5));
  await weighed(people.anna, { 0: 61 });
  await arrive(page);
  await entry(page, 0).click();
  await sheet(page).getByRole("button", { name: t.weight.remove }).click();
  await expect(undo(page)).toBeVisible();
  const button = page.getByRole("button", { name: t.weight.removeAll });
  await button.click();
  await page.getByRole("alertdialog", { name: t.weight.removeAllTitle }).getByRole("button", { name: t.actions.cancel }).click();
  expect(await storedOf(people.beat)).toHaveLength(4);
  await button.click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.weight.removeAll }).click();
  await expect(page.getByText(t.success.weightsDeleted)).toBeFocused();
  await expect(undo(page)).toHaveCount(0);
  await expect(button).toHaveCount(0);
  await expect(entries(page)).toHaveCount(0);
  expect(await storedOf(people.beat)).toEqual([]);
  expect(await storedOf(people.anna)).toHaveLength(1);
  await enter(page, "72");
  await expect(button).toBeVisible();
  await expect(page.getByText(t.success.weightsDeleted)).toHaveCount(0);
  // Nor does it come back when the only entry goes.
  await undo(page).click();
  await expect(entries(page)).toHaveCount(0);
  await expect(page.getByText(t.success.weightsDeleted)).toHaveCount(0);
});

test("a page from yesterday saves nothing for yesterday, and keeps what was typed", async ({ page }) => {
  const yesterday = addDays(today, -1);
  await weighed(people.beat, { 1: 71 });
  // As the server would have sent it a day ago.
  await page.route(`**${PATH}`, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll(today, yesterday) });
  });
  await arrive(page);
  await expect(field(page)).toHaveAccessibleDescription(fill(t.weight.replaces, { weight: "71.0" }));
  await enter(page, "72.4");
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.newDay);
  await expect(page.locator("main").getByRole("alert")).toBeFocused();
  await expect(field(page)).toHaveValue("72.4");
  await expect(field(page)).toHaveAccessibleDescription(t.weight.example);
  expect(await storedOf(people.beat)).toEqual([[yesterday, 71]]);
  await save(page).click();
  await expect(undo(page)).toBeVisible();
  expect(await storedOf(people.beat)).toEqual([[today, 72.4], [yesterday, 71]]);
});

test("a long list shows two weeks first, and all of it on demand", async ({ page }) => {
  await weighed(people.beat, everyDay(400));
  await arrive(page);
  await expect(entries(page)).toHaveCount(14);
  await page.getByRole("button", { name: "Alle 400 Einträge zeigen" }).click();
  await expect(entries(page)).toHaveCount(400);
  await expect(entry(page, 14)).toBeFocused();
  await page.getByRole("radio", { name: t.weight.periods.year }).check({ force: true });
  await expect(chart(page)).toHaveAccessibleName(/^365 Messungen/);
});

test("nobody else gets a weight to see, and it is gone from the screen after signing out", async ({ page }) => {
  await weighed(people.beat, { 0: 77.7, 1: 77.7, 2: 77.7 });
  await db`update person set role = 'admin' where id = ${people.beat}`;
  const bodies: Promise<string>[] = [];
  page.on("response", (response) => {
    if (["document", "fetch"].includes(response.request().resourceType())) bodies.push(response.text().catch(() => ""));
  });
  await arrive(page);
  await expect(chart(page)).toHaveCount(1);
  expect((await Promise.all(bodies)).join("\n")).toContain("77700");
  await signOut({ page, t });
  await page.goBack();
  await expect(page).toHaveURL("/login");
  await expect(page.getByText("77.7")).toHaveCount(0);

  bodies.length = 0;
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  for (const path of ["", "/gewicht", "/ziele", "/profil", "/personen", `/personen/${people.beat}`, "/aktivitaet"]) {
    await page.goto(`/einstellungen${path}`, { waitUntil: "networkidle" });
  }
  await page.getByRole("link", { name: t.navigation.week }).click();
  await page.waitForLoadState("networkidle");
  expect((await Promise.all(bodies)).join("\n")).not.toMatch(/\b77[.,]?7(00)?\b/);
});

test("a weight that is typed on the page of one person never lands with another", async ({ page, context }) => {
  await weighed(people.beat, { 0: 77.7 });
  await arrive(page);
  await field(page).fill("78.1");
  const beside = await context.newPage();
  await signOut({ page: beside, t });
  await signIn({ page: beside, t });
  await expect(beside).toHaveURL("/");
  await save(page).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.otherPerson);
  await page.getByRole("button", { name: t.weight.removeAll }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.weight.removeAll }).click();
  await expect(page.getByText(t.errors.otherPerson)).toHaveCount(2);
  expect(await storedOf(people.anna)).toEqual([]);
  expect(await storedOf(people.beat)).toEqual([[today, 77.7]]);
});

test("after the session has ended, what was typed stays until somebody is signed in again", async ({ page, context }) => {
  await arrive(page);
  await enter(page, "72");
  await expect(undo(page)).toBeVisible();
  await field(page).fill("78.1");
  await db`delete from session`;
  await save(page).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.signedOut);
  await expect(field(page)).toHaveValue("78.1");
  await undo(page).click();
  await expect(page.getByRole("banner").getByText(t.stock.signedOut)).toBeVisible();
  const beside = await context.newPage();
  await signIn({ page: beside, t }, member);
  await expect(beside).toHaveURL("/");
  await save(page).click();
  await expect(entry(page, 0)).toContainText("78.1 kg");
  expect(await storedOf(people.beat)).toEqual([[today, 78.1]]);
});

test("whoever comes back after a while sees the news, and keeps what they have typed even without a connection or a session", async ({ page, context }) => {
  await page.clock.install();
  await arrive(page);
  await field(page).fill("78.1");
  const comeBackLater = async () => {
    await page.clock.fastForward("02:00");
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  };
  const isKept = async () => {
    await page.waitForTimeout(1000);
    await expect(field(page)).toHaveValue("78.1");
  };
  await context.setOffline(true);
  await comeBackLater();
  await isKept();
  await context.setOffline(false);
  await weighed(people.beat, { 1: 77 });
  await comeBackLater();
  await expect(entry(page, 1)).toContainText("77.0 kg");
  await db`delete from session`;
  await comeBackLater();
  await isKept();
  await save(page).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.signedOut);
});

test("the questions before a removal say what happens, but not whether there is anything", async ({ page }) => {
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  const questions = async () => {
    await page.goto(`/einstellungen/personen/${people.beat}`);
    const texts: string[] = [];
    for (const name of [t.person.remove, t.person.leave]) {
      await page.getByRole("button", { name }).click();
      texts.push(await page.getByRole("alertdialog").innerText());
      await page.keyboard.press("Escape");
    }
    return texts;
  };
  const without = await questions();
  for (const text of without) expect(text).toContain("allfällige Gewichtseinträge werden gelöscht");
  await weighed(people.beat, everyDay(20));
  expect(await questions()).toEqual(without);
});

for (const width of [390, 1280]) {
  test(`everything works with the keyboard alone at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await weighed(people.beat, { 1: 73 });
    await arrive(page);
    const { keyboard } = page;
    const tabTo = async (target: ReturnType<typeof entry>) => {
      for (let i = 0; i < 40 && !(await target.evaluate((element) => element === document.activeElement)); i++) await keyboard.press("Tab");
      await expect(target).toBeFocused();
    };
    await tabTo(field(page));
    await keyboard.type("72.4");
    await keyboard.press("Enter");
    await expect(undo(page)).toBeFocused();
    await keyboard.press("Enter");
    await expect(page.getByText(t.weight.undone)).toBeVisible();
    // The entry of today is gone, so the title of the list has the focus, right above the others.
    await expect(page.getByRole("heading", { name: t.weight.entries })).toBeFocused();
    await keyboard.press("Tab");
    await expect(entry(page, 1)).toBeFocused();
    await keyboard.press("Enter");
    await expect(sheet(page)).toBeVisible();
    await keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(entry(page, 1)).toBeFocused();
    await keyboard.press("Enter");
    await tabTo(sheet(page).getByRole("button", { name: t.weight.remove }));
    await keyboard.press("Enter");
    await expect(undo(page)).toBeFocused();
    await expect(entries(page)).toHaveCount(0);
    await keyboard.press("Space");
    await expect(entry(page, 1)).toBeFocused();
    await page.getByRole("radio", { name: t.weight.periods.month }).focus();
    await keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: t.weight.periods.quarter })).toBeChecked();
  });
}

for (const view of VIEWS) {
  test(`everything fits on ${view.name}`, async ({ page }) => {
    await weighed(people.beat, Object.fromEntries(Object.entries(everyDay(40)).map(([day, kilos]) => [day, kilos + 60])));
    await lookThrough(page, view);
    await arrive(page);
    const picture = async (state: string) => {
      const name = `narrow-${state}-${view.width}x${view.height}-${view.text}`;
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/${name}.png`, animations: "disabled", fullPage: state === "page" });
    };
    await isInside(page, "body");
    await picture("page");
    await page.getByRole("button", { name: t.weight.otherDay }).click();
    await isInside(page, "body");
    // What stands beside the chart keeps its size and stays apart.
    const labels = await page.locator("svg[role=img] ~ div span, div:has(+ svg[role=img]) > span").evaluateAll((spans) =>
      spans.map((span) => span.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x, y, width, height })),
    );
    for (const [i, one] of labels.entries()) {
      for (const other of labels.slice(i + 1)) {
        const isApart = one.x + one.width <= other.x + 1 || other.x + other.width <= one.x + 1 || one.y + one.height <= other.y + 1 || other.y + other.height <= one.y + 1;
        expect(isApart, JSON.stringify([one, other])).toBe(true);
      }
    }
    await entry(page, 0).click();
    await isInside(page, "[role=dialog]");
    await picture("sheet");
    await sheet(page).getByLabel(t.weight.field).fill("130");
    await sheet(page).getByRole("button", { name: t.actions.save }).click();
    await expect(undo(page)).toBeInViewport({ ratio: 1 });
    await picture("undo");
    // In the one column for all notes, and with nothing above it.
    await expect(page.getByRole("banner").getByRole("status").filter({ has: undo(page) })).toHaveCount(1);
    await expect.poll(() => isUncovered(undo(page))).toBe(true);
    await isInside(page, "body");
    // The end of the page can be reached all the same.
    const removeAll = page.getByRole("button", { name: t.weight.removeAll });
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => isUncovered(removeAll)).toBe(true);
    await picture("end");
    await undo(page).click();
    await expect(page.getByText(t.weight.undone)).toBeVisible();
  });
}
