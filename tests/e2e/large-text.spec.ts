import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { cookbook, planWeek } from "./swiss-week";
import { isInside, lookThrough } from "./views";

test.describe.configure({ timeout: 90_000 });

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
        const broken = await page.getByRole("switch").evaluate((button: HTMLButtonElement) => {
          const text = button.labels[0]!.firstChild!;
          return [...text.textContent!.matchAll(/[^\s-]+/g)].flatMap(({ 0: word, index }) => {
            const range = document.createRange();
            range.setStart(text, index);
            range.setEnd(text, index + word.length);
            return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1 ? word : [];
          });
        });
        expect(broken, path).toEqual([]);
        await isInside(page, "main");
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
