import { expect, test } from "@playwright/test";
import { addDays } from "@/domain/dates";
import { messages } from "@/messages";
import { signIn } from "./household";
import { isInside, lookThrough, VIEWS } from "./views";
import { createKitchen } from "./recipes";
import { NEW_LIST, planShopping, startList, sunday, tick } from "./shopping";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", actionTimeout: 10_000 });

const t = messages["de-CH"];
const texts = t.shopping;
const LARGE_AND_NARROW = { name: "a very small phone with text at 200 %", width: 320, height: 640, text: 200 };

for (const [locale, language] of [["en-GB", "en"], ["es-ES", "es"], ["fr-FR", "fr"], ["it-IT", "it"]] as const) {
  test.describe(language, () => {
    test.use({ locale });
    test("an amount stands beside its food on a very small phone", async ({ page }) => {
      const kitchen = await createKitchen();
      await planShopping(kitchen);
      await startList(kitchen.ctx);
      await signIn({ page, t: messages[language] });
      await expect(page).toHaveURL("/");
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto("/einkauf");
      const about = page.locator("main li[data-line]").filter({ hasText: messages[language].stock.about.split("{")[0]! });
      await expect(about.first()).toBeVisible();
      const below = await about.evaluateAll((rows) =>
        rows.filter((row) => row.querySelector("[role=checkbox]")!.getBoundingClientRect().bottom <= row.querySelector("[role=checkbox] + button")!.getBoundingClientRect().top)
          .map((row) => (row as HTMLElement).innerText),
      );
      expect(below).toEqual([]);
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/narrow-list-320-${language}.png`, fullPage: true });
      await isInside(page, "body");
    });
  });
}

for (const view of [...VIEWS, LARGE_AND_NARROW]) {
  test(`the shopping list can be used on ${view.name}`, async ({ page }) => {
    const { ctx } = await createKitchen().then(async (kitchen) => (await planShopping(kitchen), kitchen));
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await lookThrough(page, view);
    const picture = async (what: string) => {
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/narrow-${what}-${view.width}x${view.height}-${view.text}.png` });
    };

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(NEW_LIST);
    await expect(page.getByRole("group", { name: "Lauch" })).toBeAttached();
    await picture("new-list");
    await isInside(page, "body");
    await page.getByRole("group", { name: "Kartoffel", exact: true }).getByRole("button", { name: t.newList.some }).click();
    await isInside(page, "body");
    await startList(ctx, addDays(sunday, -2), ["Geburtstagskerzen für den Kindergeburtstag"]);
    await tick(ctx, "Lauch");

    await page.goto("/einkauf");
    await expect(page.getByRole("checkbox", { name: /^Lauch/ })).toBeAttached();
    await picture("list");
    await isInside(page, "body");
    // Below the title, which scrolls away.
    const header = await page.locator("main header > *").last().evaluate((element) => ({
      isSticky: getComputedStyle(element).position === "sticky", height: element.getBoundingClientRect().height,
    }));
    if (header.isSticky) expect(header.height).toBeLessThan(view.height / 5);

    const thursday = page.getByRole("group", { name: texts.onlyOneDay }).getByRole("button", { name: /^Donnerstag/ });
    await thursday.click();
    await expect(page.getByRole("checkbox", { name: /^Kürbis/ })).toHaveCount(0);
    await picture("one-day");
    await isInside(page, "body");
    await thursday.click();

    const sheet = page.getByRole("dialog");
    await page.getByRole("button", { name: /mehr zu Peperoni/ }).click();
    await expect(sheet).toBeVisible();
    await isInside(page, "[role=dialog]");
    await picture("item");
    await sheet.getByRole("button", { name: texts.have }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole("button", { name: texts.changeLastDay }).click();
    await isInside(page, "[role=dialog]");
    await page.keyboard.press("Escape");

    await page.route("**/api/shopping", (route) => route.abort());
    await page.getByRole("checkbox", { name: /^Kürbis/ }).click();
    await expect(page.getByText(texts.trouble.unreachable)).toBeVisible();
    await isInside(page, "body");
    await picture("offline");
    // It must not hide the list.
    const note = (await page.getByRole("status").filter({ hasText: texts.trouble.unreachable }).locator("> *").boundingBox())!;
    expect(note.height).toBeLessThan(view.height / 3);
  });
}
