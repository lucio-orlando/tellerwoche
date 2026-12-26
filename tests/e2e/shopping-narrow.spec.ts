import { expect, test } from "@playwright/test";
import { addDays } from "@/domain/dates";
import { messages } from "@/messages";
import { signIn } from "./household";
import { isInside, lookThrough, VIEWS } from "./views";
import { createKitchen } from "./recipes";
import { planShopping, startList, sunday, tick } from "./shopping";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH", actionTimeout: 10_000 });

const t = messages["de-CH"];
const texts = t.shopping;
const LARGE_AND_NARROW = { name: "a very small phone with text at 200 %", width: 320, height: 640, text: 200 };

for (const { name, ...view } of [...VIEWS, LARGE_AND_NARROW]) {
  test(`the shopping list can be used on ${name}`, async ({ page }) => {
    const { ctx } = await createKitchen().then(async (kitchen) => (await planShopping(kitchen), kitchen));
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    await lookThrough(page, view);
    const picture = async (what: string) => {
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/narrow-${what}-${view.width}x${view.height}-${view.text}.png` });
    };

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/einkauf/check");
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
    const header = await page.locator("main header").evaluate((element) => ({
      isSticky: getComputedStyle(element).position === "sticky", height: element.getBoundingClientRect().height,
    }));
    if (header.isSticky) expect(header.height).toBeLessThan(view.height / 5);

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
