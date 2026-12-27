import { expect, type JSHandle, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { planShopping, startList } from "./shopping";
import { cookbook, planWeek } from "./swiss-week";
import { isInside, lookThrough } from "./views";
import { openDay } from "./week-page";

test.describe.configure({ timeout: 90_000 });

/** The words of a text that go on in the next line. */
const brokenWords = (text: JSHandle<Element>) =>
  text.evaluate((element) => {
    const words = element.firstChild!;
    return [...words.textContent!.matchAll(/[^\s-]+/g)].flatMap(({ 0: word, index }) => {
      const range = document.createRange();
      range.setStart(words, index);
      range.setEnd(words, index + word.length);
      return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1 ? word : [];
    });
  });

const SMALL = { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200 };

for (const locale of LOCALES) {
  test.describe(locale, () => {
    test.use({ locale });
    const t = messages[locale];

    test(`recipes, people and two-factor login fit on ${SMALL.name}`, async ({ page }) => {
      const { ctx, beat } = await createKitchen();
      const fits = async (path: string, ready: (page: Page) => Promise<void> = async () => {}) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await ready(page);
        await test.step(path, () => isInside(page, "main"));
      };
      await lookThrough(page, SMALL);
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      await fits("/rezepte");
      await fits("/rezepte/neu");
      const open = await importRecipe(ctx, LEEK_PIE);
      const { "1 Packung Petersilie": _one, "2 EL Zauberpulver": _two, ...lines } = LEEK_PIE.lines;
      const settled = await importRecipe(ctx, { ...LEEK_PIE, lines });
      await db`update recipe_ingredient set uncertain = false where recipe_id = ${settled}`;
      await fits(`/rezepte/${open}`);
      await fits(`/rezepte/${settled}`);
      await fits("/einstellungen");
      await fits(`/einstellungen/personen/${beat}`);
      await fits("/einstellungen/zwei-faktor", async () => {
        await page.getByRole("button", { name: t.twoFactor.start }).click();
        await expect(page.getByRole("img", { name: t.twoFactor.qrCode })).toBeVisible();
      });
    });

    test(`the words beside a switch stay whole on ${SMALL.name}`, async ({ page }) => {
      const { mia } = await createKitchen();
      await lookThrough(page, SMALL);
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      for (const path of ["/einstellungen/ziele", `/einstellungen/personen/${mia}`]) {
        await page.goto(path);
        await page.evaluate(() => document.fonts.ready);
        const label = await page.getByRole("switch").evaluateHandle((button: HTMLButtonElement) => button.labels[0]!);
        expect(await brokenWords(label), path).toEqual([]);
        await isInside(page, "main");
      }
    });

    test("with large text, the hint in a search is shorter and not cut off", async ({ page }) => {
      await importRecipe((await createKitchen()).ctx, LEEK_PIE);
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      for (const [path, label] of [["/vorrat", t.stock.search], ["/rezepte", t.recipes.search]] as const) {
        for (const width of [320, 390]) {
          await page.setViewportSize({ width, height: 844 });
          await page.goto(path);
          await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
          const field = page.getByRole("searchbox", { name: label });
          const hint = page.getByRole("main").getByText(t.actions.search, { exact: true });
          await expect(hint, `${path}, ${width} px`).toBeVisible();
          const [box, around] = [(await hint.boundingBox())!, (await field.boundingBox())!];
          expect(box.x + box.width, `${path}, ${width} px`).toBeLessThanOrEqual(around.x + around.width);
          await field.fill("R");
          await expect(hint).toBeHidden();
        }
      }
    });

    test("with large text, the words of a row stay whole, and so does its button", async ({ page }) => {
      const kitchen = await createKitchen();
      await planShopping(kitchen);
      await startList(kitchen.ctx);
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      await db`
        insert into session (user_id, verifier_hash, rotated_at, confirmed_at, expires_at, user_agent, created_at)
        values (${kitchen.ctx.userId}, 'other', now(), now(), now() + interval '1 day', 'other', now())`;
      for (const [width, text] of [[320, 200], [390, 200], [320, 150]] as const) {
        await page.setViewportSize({ width, height: 844 });
        const enlarge = () => page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
        await page.goto("/einkauf");
        await enlarge();
        const lastDay = page.locator("main li").filter({ has: page.getByRole("button", { name: t.shopping.changeLastDay }) });
        const title = lastDay.getByText(t.shopping.lastDay, { exact: true });
        for (const words of [title, title.locator("+ *")]) {
          expect(await brokenWords((await words.elementHandle())!), `${width} px, ${text} %`).toEqual([]);
        }
        await page.goto("/einstellungen/geraete");
        await enlarge();
        const end = page.getByRole("button", { name: fill(t.devices.endOf, { device: t.devices.unknown }) });
        expect(await end.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth), `${width} px, ${text} %`).toBeLessThanOrEqual(0);
      }
    });

    test(`the short names of the days stay whole, and within their tiles, on ${SMALL.name}`, async ({ page }) => {
      const { ctx } = await createKitchen();
      await cookbook(ctx);
      await lookThrough(page, SMALL);
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      const monday = addDays(mondayOf(todayInZurich()), 7);
      await page.goto(`/?woche=${monday}`);
      await openDay(page, monday);
      await page.locator(`[data-add]`).filter({ visible: true }).first().click();
      const sheet = page.getByRole("dialog");
      await sheet.getByRole("button", { name: /Älplermagronen/ }).click();
      await sheet.getByRole("button", { name: t.plan.changeWhen }).click();
      const names = sheet.getByRole("group", { name: t.plan.day }).locator("label > [aria-hidden]:nth-of-type(2)");
      await expect(names).toHaveCount(7);
      for (const name of await names.all()) {
        expect(await brokenWords(await name.evaluateHandle((element) => element))).toEqual([]);
        const [word, tile] = [(await name.boundingBox())!, (await name.locator("..").boundingBox())!];
        expect(word.width, (await name.textContent())!).toBeLessThanOrEqual(tile.width);
      }
      await isInside(page, "[role=dialog]");
    });

    test("the two dates of a week stay whole on a small phone", async ({ page }) => {
      await planShopping(await createKitchen());
      await signIn({ page, t });
      await expect(page).toHaveURL("/");
      await page.goto("/einkauf/check");
      const week = page.getByRole("group", { name: t.plan.day }).locator("p");
      // To the next one with two months.
      while (!(await week.textContent())!.includes(" – ")) await page.getByRole("button", { name: t.plan.laterDays }).click();
      for (const [width, text] of [[320, 100], [390, 200]] as const) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
        const lines = await week.evaluate((element) => {
          const found = new Map<number, string>();
          const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          while (texts.nextNode()) {
            for (const { 0: word, index } of texts.currentNode.textContent!.matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(texts.currentNode, index);
              range.setEnd(texts.currentNode, index + word.length);
              const top = Math.round(range.getBoundingClientRect().top);
              found.set(top, `${found.get(top) ?? ""}${word} `);
            }
          }
          return [...found.values()];
        });
        const isWhole = (await week.textContent())!.replaceAll("\u00a0", " ").split(" – ").map((date) => lines.some((line) => line.includes(date)));
        expect(isWhole, `${width} px, ${text} %: ${lines.join("/ ")}`).toEqual([true, true]);
      }
    });

    for (const text of [100, 200]) {
      test(`on a very small phone with text at ${text} %, the nutrients are whole words, side by side if they fit`, async ({ page }) => {
        const { ctx } = await createKitchen();
        const recipe = await importRecipe(ctx, LEEK_PIE);
        await lookThrough(page, { ...SMALL, text });
        await signIn({ page, t });
        await expect(page).toHaveURL("/");
        await page.goto(`/rezepte/${recipe}`);
        const lines = await Promise.all(
          [t.nutrition.protein, t.nutrition.fat, t.nutrition.carbs].map((name) =>
            page.getByRole("term").filter({ hasText: name }).evaluate((term) => {
              const linesIn = (element: Element) => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size;
              };
              return { top: term.getBoundingClientRect().top, name: linesIn(term), amount: linesIn(term.nextElementSibling!) };
            }),
          ),
        );
        expect(lines.map(({ name, amount }) => [name, amount])).toEqual([[1, 1], [1, 1], [1, 1]]);
        if (text === 100) expect(new Set(lines.map(({ top }) => Math.round(top))).size).toBe(1);
        await isInside(page, "main");
      });
    }
  });
}

test("no word for a measure breaks, however small the phone is", async ({ page }) => {
  const t = messages.en;
  const { ctx } = await createKitchen();
  const parsley = LEEK_PIE.lines["1 Packung Petersilie"];
  const measures = ["Packung", "Esslöffel", "tablespoons", "cucharaditas"];
  const recipe = await importRecipe(ctx, { ...LEEK_PIE, lines: Object.fromEntries(measures.map((measure) => [`2 ${measure} Petersilie`, parsley])) });
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/rezepte/${recipe}`);
  for (const [width, text] of [[320, 200], [260, 100], [320, 100]] as const) {
    await page.setViewportSize({ width, height: SMALL.height });
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text);
    for (const measure of measures) {
      const lines = await page.getByRole("region", { name: t.recipe.ingredients }).getByText(`2 ${measure}`, { exact: true }).evaluate((amount, word) => {
        const range = document.createRange();
        range.setStart(amount.firstChild!, amount.textContent.indexOf(word));
        range.setEnd(amount.firstChild!, amount.textContent.length);
        return range.getClientRects().length;
      }, measure);
      expect(lines, `${measure}, ${width} px, ${text} %`).toBe(1);
    }
    await isInside(page, "main");
  }
});

test(`somebody else's change is read from its first word on ${SMALL.name}`, async ({ page }) => {
  const t = messages.en;
  const kitchen = await createKitchen();
  const monday = addDays(mondayOf(todayInZurich()), 7);
  await planWeek(kitchen, await cookbook(kitchen.ctx), monday);
  await lookThrough(page, SMALL);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/?woche=${monday}`);
  await openDay(page, addDays(monday, 5));
  await page.getByRole("button", { name: /Älplermagronen/ }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: t.plan.moreGuests }).click();
  await db`update planned_meal set version = version + 1`;
  await sheet.getByRole("button", { name: t.actions.save }).click();
  const message = sheet.getByRole("alert");
  await expect(message).toBeFocused();
  await expect.poll(async () => (await message.boundingBox())!.y).toBeGreaterThanOrEqual((await sheet.boundingBox())!.y);
  await isInside(page, "[role=dialog]");
});

test("a button with only an icon has a larger one with larger text", async ({ page }) => {
  const t = messages.en;
  const { ctx } = await createKitchen();
  const recipe = await importRecipe(ctx, LEEK_PIE);
  await lookThrough(page, SMALL);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  await page.goto(`/rezepte/${recipe}`);
  const { width, height } = (await page.getByRole("link", { name: t.actions.edit, exact: true }).locator("svg").boundingBox())!;
  expect([width, height]).toEqual([40, 40]);
});
