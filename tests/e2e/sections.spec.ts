import { expect, type Page, test } from "@playwright/test";
import { SECTIONS } from "@/domain/food";
import { messages } from "@/messages";
import { getSections, saveSections } from "@/server/sections";
import { member } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { fillPantry } from "./pantry";
import { createKitchen } from "./recipes";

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
  await page.goto("/einstellungen");
  await page.getByRole("link", { name: t.shopSections.title }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.shopSections.title })).toBeVisible();
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const names = (page: Page) => page.locator("main ol label > span:first-of-type").allTextContents();
const usual = SECTIONS.map((section) => t.sections[section]);
const saved = (page: Page) => expect(page.locator("main").getByRole("status").filter({ hasText: t.success.saved })).toBeVisible();

test("the keyboard alone reorders and renames, and the stock follows at once", async ({ page }) => {
  await fillPantry(kitchen.ctx);
  await arrive(page);
  expect(await names(page)).toEqual(usual);
  await page.getByRole("radio", { name: t.sections.fleisch_fisch }).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: t.sections.milch_eier })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(button(page, t.shopSections.up)).toBeFocused();
  const place = await button(page, t.shopSections.up).boundingBox();
  await page.keyboard.press("Enter");
  // A second tap at the same place has to hit the same button.
  expect(await button(page, t.shopSections.up).boundingBox()).toEqual(place);
  await expect(page.getByText(`${t.sections.milch_eier}, jetzt an Stelle 2 von 10`)).toBeAttached();
  await page.keyboard.press("Enter");
  // It goes no further, and the focus stays.
  await page.keyboard.press("Enter");
  await expect(button(page, t.shopSections.up)).toBeFocused();
  expect((await names(page)).slice(0, 3)).toEqual([t.sections.milch_eier, t.sections.gemuese_fruechte, t.sections.fleisch_fisch]);
  await expect(page.getByText(t.shopSections.unsaved)).toBeVisible();

  await button(page, t.shopSections.rename).press("Enter");
  await expect(page.getByLabel(t.shopSections.name)).toBeFocused();
  await page.getByLabel(t.shopSections.name).fill("Kühlregal");
  await page.keyboard.press("Enter");
  await expect(button(page, t.shopSections.rename)).toBeFocused();
  await button(page, t.actions.save).press("Enter");
  await saved(page);
  expect((await getSections(kitchen.ctx))[0]).toEqual({ section: "milch_eier", label: "Kühlregal" });

  await page.getByRole("link", { name: t.stock.title, exact: true }).click();
  // What runs out comes first, then the sections in their new order.
  await expect(page.locator("main section h2").nth(0)).toHaveText(t.stock.low);
  await expect(page.locator("main section h2").nth(1)).toHaveText("Kühlregal");
  await page.getByRole("searchbox").fill("Omas Granola");
  await button(page, t.ownFood.title).click();
  await expect(page.getByLabel(t.ownFood.section).locator("option").first()).toHaveText("Kühlregal");
});

for (const [name, height] of [["a phone", 844], ["a low screen", 500]] as const) {
  test(`on ${name}, no button moves when the bar says that something is not saved`, async ({ page }) => {
    await arrive(page);
    await page.setViewportSize({ width: 390, height });
    await page.getByRole("radio", { name: t.sections.getraenke }).check();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const placeOf = (tool: string) => button(page, tool).evaluate((element) => Math.round(element.getBoundingClientRect().top + (innerHeight < 544 ? scrollY : 0)));
    const before = [await placeOf(t.shopSections.up), await placeOf(t.actions.save)];
    await button(page, t.shopSections.up).click();
    await expect(page.getByText(t.shopSections.unsaved)).toBeVisible();
    expect([await placeOf(t.shopSections.up), await placeOf(t.actions.save)]).toEqual(before);
  });
}

for (const [name, viewport] of [["a phone", { width: 390, height: 700 }], ["a wide screen", { width: 1280, height: 640 }]] as const) {
  test(`on ${name}, neither the section with the focus nor one that moves lies behind the bar`, async ({ page }) => {
    await arrive(page);
    await page.setViewportSize(viewport);
    const isAboveBar = async (what: string) => {
      const section = (await page.locator("main li").filter({ has: page.locator(":checked") }).boundingBox())!;
      const bar = (await page.locator("main div").filter({ has: button(page, t.actions.save) }).last().boundingBox())!;
      expect(section.y + section.height, what).toBeLessThanOrEqual(bar.y);
    };
    await page.getByRole("radio", { name: usual[0] }).check();
    for (const section of usual.slice(1)) {
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("radio", { name: section })).toBeFocused();
      await isAboveBar(section);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole("radio", { name: usual[0] }).check();
    await button(page, t.shopSections.down).focus();
    for (let place = 2; place <= usual.length; place++) {
      await page.keyboard.press("Enter");
      await expect(page.getByText(`${usual[0]}, jetzt an Stelle ${place} von ${usual.length}`)).toBeAttached();
      // Once it has moved, the page follows.
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await isAboveBar(`at place ${place}`);
    }
  });
}

test("a section stays in sight above notes that take half of a small phone", async ({ page }) => {
  await arrive(page);
  await page.setViewportSize({ width: 390, height: 600 });
  const notes = page.locator("header:has(nav) > div").first();
  await notes.evaluate((element) => void (element.style.height = "300px"));
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--notes"))).toBe("300px");
  await page.getByRole("radio", { name: usual[0] }).check();
  for (const section of usual.slice(1)) {
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: section })).toBeFocused();
    const { y, height } = (await page.locator("main li").filter({ has: page.locator(":checked") }).boundingBox())!;
    expect(y, section).toBeGreaterThanOrEqual(0);
    expect(y + height, section).toBeLessThanOrEqual((await notes.boundingBox())!.y);
  }
});

test("a name of one's own stays in every language, and an empty one follows the language", async ({ page, browser }) => {
  await arrive(page);
  await page.getByRole("radio", { name: t.sections.brot }).check();
  await button(page, t.shopSections.rename).click();
  await page.getByLabel(t.shopSections.name).fill(" Beck   <b>Müller</b> ");
  await button(page, t.shopSections.renameSubmit).click();
  await button(page, t.actions.save).click();
  await saved(page);
  const context = await browser.newContext({ locale: "es" });
  const spanish = await context.newPage();
  await signIn({ page: spanish, t: messages.es });
  await expect(spanish).toHaveURL("/");
  await spanish.goto("/einstellungen/abteilungen");
  await expect(spanish.getByRole("radio", { name: "Beck <b>Müller</b>" })).toBeVisible();
  await expect(spanish.getByRole("radio", { name: messages.es.sections.vorrat })).toBeVisible();
  await context.close();

  await button(page, t.shopSections.rename).click();
  await page.getByLabel(t.shopSections.name).fill(" ");
  await button(page, t.shopSections.renameSubmit).click();
  expect(await names(page)).toEqual(usual);
});

test("whoever was slower sees it, and decides by saving again", async ({ page }) => {
  await arrive(page);
  await page.getByRole("radio", { name: t.sections.brot }).check();
  await button(page, t.shopSections.up).click();
  const before = await getSections(kitchen.ctx);
  await saveSections(kitchen.ctx, [...before].reverse(), before);
  await button(page, t.actions.save).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.conflict);
  expect((await names(page))[2]).toBe(t.sections.brot);
  await button(page, t.actions.save).click();
  await saved(page);
  expect((await getSections(kitchen.ctx))[2]!.section).toBe("brot");
});

test("without a connection or a login, the new order stays", async ({ page }) => {
  await arrive(page);
  await page.getByRole("radio", { name: t.sections.brot }).check();
  await button(page, t.shopSections.up).click();
  const order = await names(page);
  await page.context().setOffline(true);
  await button(page, t.actions.save).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.unconfirmed);
  await page.context().setOffline(false);
  await db`delete from session`;
  await page.context().clearCookies();
  await button(page, t.actions.save).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.signedOut);
  expect(await names(page)).toEqual(order);
});

test("members do not find the page", async ({ page }) => {
  await signIn({ page, t }, member);
  await expect(page).not.toHaveURL("/login");
  await page.goto("/einstellungen");
  await expect(page.getByRole("link", { name: t.people.title })).toBeVisible();
  await expect(page.getByRole("link", { name: t.shopSections.title })).toHaveCount(0);
  await page.goto("/einstellungen/abteilungen");
  await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
});

test("without an answer, nobody waits longer than ten seconds, and saving again is safe", async ({ page }) => {
  await arrive(page);
  await page.getByRole("radio", { name: t.sections.fleisch_fisch }).check();
  await button(page, t.shopSections.up).click();
  const order = await names(page);
  // It arrives, but its answer never does.
  await page.route("**/einstellungen/abteilungen", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
  }, { times: 1 });
  await button(page, t.actions.save).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(t.errors.unconfirmed, { timeout: 13_000 });
  expect(await names(page)).toEqual(order);
  await button(page, t.actions.save).click();
  await saved(page);
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await page.getByRole("link", { name: t.navigation.stock, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: t.stock.title })).toBeVisible();
});
