import { expect, type Page, test } from "@playwright/test";
import { LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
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
  });
}
