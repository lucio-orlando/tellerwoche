import { expect, type Page, test } from "@playwright/test";
import { LOCALES } from "@/i18n/locale";
import { type Messages, messages } from "@/messages";
import { db } from "./db";
import { createHousehold, signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { planShopping, startList } from "./shopping";
import { cookbook } from "./swiss-week";
import { isInside, lookThrough, VIEWS } from "./views";

const PLACES = [["/", "week"], ["/einkauf", "shopping"], ["/rezepte", "recipes"], ["/vorrat", "stock"]] as const;
const SCREENS = [
  { name: "a phone", viewport: { width: 390, height: 844 }, isWide: false },
  { name: "a narrow wide screen", viewport: { width: 900, height: 700 }, isWide: true },
  { name: "a wide screen", viewport: { width: 1280, height: 800 }, isWide: true },
];
const LARGE_AND_NARROW = { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200 };
/** What stands around a control that has the focus. */
const RING = 5;
const tabs = (page: Page, t: Messages) => page.getByRole("navigation", { name: t.navigation.label }).getByRole("link");
const settings = (page: Page, t: Messages) => page.getByRole("link", { name: t.navigation.settings, exact: true });

for (const { name, viewport, isWide } of SCREENS) {
  test(`on ${name}, each of the four places leads to the other three and to the settings`, async ({ page }) => {
    const t = messages.en;
    await page.setViewportSize(viewport);
    await createHousehold();
    await db`update person set name = 'élodie' where name = 'Anna'`;
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    const lookAt = async (path: string, place: (typeof PLACES)[number][1]) => {
      await page.goto(path);
      await expect(tabs(page, t)).toHaveCount(4);
      await expect(tabs(page, t).and(page.locator("[aria-current=page]"))).toHaveText(t.navigation[place]);
      await expect(settings(page, t)).toHaveCount(1);
      await expect(settings(page, t)).toHaveText("É");
      await expect(settings(page, t)).not.toHaveAttribute("aria-current");
      const { x, y, width, height } = (await settings(page, t).boundingBox())!;
      expect([width, height]).toEqual([44, 44]);
      // At the top right.
      expect(y).toBeLessThan(80);
      expect(viewport.width - x - width).toBeLessThanOrEqual(28);
    };
    // First without anything, as each place then has another header, and then with a recipe and a list.
    for (const [path, place] of PLACES) await lookAt(path, place);
    const kitchen = await createKitchen();
    await db`update person set name = 'élodie' where name = 'Anna'`;
    await importRecipe(kitchen.ctx, LEEK_PIE);
    await planShopping(kitchen);
    await startList(kitchen.ctx);
    await page.context().clearCookies();
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    for (const [path, place] of PLACES) await lookAt(path, place);

    await settings(page, t).click();
    await expect(page.getByRole("heading", { level: 1, name: t.settings.title })).toBeVisible();
    await expect(tabs(page, t).and(page.locator("[aria-current]"))).toHaveCount(0);
    // A phone shows it only where it leads somewhere else.
    await expect(settings(page, t)).toHaveCount(isWide ? 1 : 0);
    if (isWide) await expect(settings(page, t)).toHaveAttribute("aria-current", "page");
  });
}

test("the round button follows a new name at once", async ({ page }) => {
  const t = messages.en;
  await page.setViewportSize({ width: 1280, height: 800 });
  await createHousehold();
  await signIn({ page, t });
  await expect(settings(page, t)).toHaveText("A");
  await page.goto("/einstellungen/profil");
  await page.getByLabel(t.fields.name, { exact: true }).fill("👩‍🍳 Mia");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByRole("banner").getByRole("link", { name: t.navigation.settings, exact: true })).toHaveText("👩‍🍳");
});

test("on a wide screen, the bar at the top stays in sight and covers nothing that has the focus", async ({ page }) => {
  const t = messages.en;
  await page.setViewportSize({ width: 1000, height: 500 });
  await createHousehold();
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto("/einstellungen");
  await page.getByRole("button", { name: t.actions.signOut }).focus();
  const bar = (await page.getByRole("banner").boundingBox())!;
  expect([bar.y, bar.height]).toEqual([0, 76]);
  await expect(tabs(page, t).first()).toBeInViewport({ ratio: 1 });
  const theme = page.getByRole("button", { name: t.settings.theme.light });
  while (!(await theme.evaluate((button) => button === document.activeElement))) {
    await page.keyboard.press("Shift+Tab");
    const top = await page.evaluate(() => document.activeElement!.closest("main") && document.activeElement!.getBoundingClientRect().top);
    if (top === null) throw new Error("The focus has left the page");
    expect(top).toBeGreaterThanOrEqual(76);
  }
});

test("on a phone on its side, nothing that has the focus lies behind the navigation", async ({ page }) => {
  const t = messages.en;
  const { ctx } = await createKitchen();
  await cookbook(ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await db`
    insert into session (user_id, verifier_hash, rotated_at, confirmed_at, expires_at, user_agent, created_at)
    select ${ctx.userId}, agent, now(), now(), now() + interval '1 day', agent, now() from unnest(array['One', 'Two', 'Three', 'Four']) as agent`;
  await page.setViewportSize({ width: 640, height: 400 });
  for (const path of ["/rezepte", "/einstellungen", "/einstellungen/personen", "/einstellungen/geraete"]) {
    await page.goto(path);
    await expect(page.locator("main li").nth(2)).toBeVisible();
    await page.locator("#content").focus();
    for (let step = 1; ; step++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const { bottom } = document.activeElement!.getBoundingClientRect();
        return { isInPage: document.activeElement!.closest("main") !== null, what: document.activeElement!.outerHTML.slice(0, 90), bottom };
      });
      if (!focused.isInPage) break;
      const { y } = (await page.getByRole("banner").boundingBox())!;
      expect(focused.bottom + RING, `${path}, ${step}: ${focused.what}`).toBeLessThanOrEqual(y);
    }
    expect(await page.evaluate(() => scrollY), `${path} has more than fits on the screen`).toBeGreaterThan(100);
  }
});

test("pages without the navigation keep no room for it, and show whatever has the focus", async ({ page }) => {
  await lookThrough(page, LARGE_AND_NARROW);
  const goThrough = async (path: string) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    // Half a rem for the ring.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom), path).toBe("16px");
    for (let step = 1; ; step++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const { top, bottom, height } = document.activeElement!.getBoundingClientRect();
        const isInSight = height > innerHeight ? top < innerHeight && bottom > 0 : top >= 0 && bottom <= innerHeight;
        return { isInPage: document.activeElement !== document.body, what: document.activeElement!.outerHTML.slice(0, 90), isInSight };
      });
      if (!focused.isInPage) return expect(step, path).toBeGreaterThan(3);
      expect(focused.isInSight, `${path}, ${step}: ${focused.what}`).toBe(true);
    }
  };
  await goThrough("/setup");
  const { ctx } = await createKitchen();
  const recipe = await importRecipe(ctx, LEEK_PIE);
  await goThrough("/login");
  await signIn({ page, t: messages.en });
  await expect(page).toHaveURL("/");
  await goThrough(`/rezepte/${recipe}/kochen`);
});

test("on a wide screen, a page keeps room for the navigation at its top only if it has one", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await createHousehold();
  const room = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop);
  await page.goto("/login");
  // Half a rem for the ring.
  expect(await room()).toBe("8px");
  await signIn({ page, t: messages.en });
  await expect(page).toHaveURL("/");
  expect(await room()).toBe("84px");
});

for (const { name, viewport } of SCREENS) {
  test(`on ${name}, the page stays where it is while the keyboard goes through the navigation`, async ({ page }) => {
    const t = messages.en;
    await page.setViewportSize({ ...viewport, height: 500 });
    await createHousehold();
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await page.goto("/einstellungen");
    await expect(page.locator("main li").nth(2)).toBeVisible();
    await page.evaluate(() => scrollTo(0, 300));
    await tabs(page, t).first().focus();
    for (const place of PLACES.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(tabs(page, t).filter({ hasText: t.navigation[place[1]] })).toBeFocused();
    }
    expect(await page.evaluate(() => scrollY)).toBe(300);
  });
}

test("every word of the navigation stands whole on one line, in every language and on every phone", async ({ browser }) => {
  test.setTimeout(90_000);
  await createHousehold();
  for (const locale of LOCALES) {
    const t = messages[locale];
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    for (const { name, width, height, text } of [...VIEWS, LARGE_AND_NARROW]) {
      const view = await context.newPage();
      await lookThrough(view, { name, width, height, text });
      await view.goto("/einstellungen");
      const navigation = view.getByRole("navigation", { name: t.navigation.label });
      await view.evaluate(() => document.fonts.ready);
      const labels = await navigation.getByRole("link").evaluateAll((links) =>
        links.map((link) => {
          const label = link.lastElementChild!;
          const range = document.createRange();
          range.selectNodeContents(label);
          const { left, right } = range.getBoundingClientRect();
          return { text: label.textContent, lines: range.getClientRects().length, left, right, size: parseFloat(getComputedStyle(label).fontSize) };
        }),
      );
      const { label: _label, settings: _settings, ...names } = t.navigation;
      expect(labels.map(({ text }) => text), name).toEqual(Object.values(names));
      expect(labels.filter(({ lines }) => lines !== 1), `${locale}, ${name}`).toEqual([]);
      // Two words must not look like one.
      const gaps = labels.slice(1).map(({ left }, index) => left - labels[index]!.right);
      expect(Math.min(...gaps), `${locale}, ${name}: ${gaps}`).toBeGreaterThan(3);
      if (text === 100 && width >= 260) {
        expect(Math.min(...labels.map(({ size }) => size)), `${locale}, ${name}`).toBeGreaterThanOrEqual(width >= 320 ? 14.5 : 14);
      }
      await isInside(view, "nav");
      if (process.env.SCREENS) {
        await view.screenshot({ path: `${process.env.SCREENS}/navigation-${locale}-${width}-${text}.png`, clip: { x: 0, y: height - 140, width, height: 140 } });
      }
      await view.close();
    }
    await context.close();
  }
});
