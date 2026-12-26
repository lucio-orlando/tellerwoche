import { expect, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { member } from "./app";
import { everywhere } from "./everywhere";
import { createHousehold, signIn } from "./household";
import { everyDay, type Measured, weighed } from "./weights";

test.setTimeout(300_000);

const PATH = "/einstellungen/gewicht";

const chooseYear = (page: Page) => page.getByRole("radio", { name: messages["de-CH"].weight.periods.year }).check({ force: true });

test("the page about the weight looks right everywhere", async ({ browser }) => {
  const { beat } = await createHousehold();
  await everywhere(browser, async ({ page, t, check }) => {
    await weighed(beat, {});
    await signIn({ page, t }, member);
    await expect(page).toHaveURL("/");
    await page.goto(PATH);
    await expect(page.getByText(t.weight.needed)).toBeVisible();
    await check("weight-empty");
    await weighed(beat, everyDay(400));
    await page.reload();
    await check("weight");
    await page.getByRole("img").scrollIntoViewIfNeeded();
    await check("weight-chart");
    await page.getByRole("button", { name: t.weight.otherDay }).click();
    await page.getByRole("button", { name: t.actions.save }).click();
    await expect(page.getByText(t.errors.invalidOwnWeight)).toBeVisible();
    await check("weight-wrong");
    await page.getByRole("region", { name: t.weight.entries }).getByRole("button").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await check("weight-entry");
    await page.getByRole("dialog").getByRole("button", { name: t.weight.remove }).click();
    await expect(page.getByRole("button", { name: t.weight.undo })).toBeFocused();
    await page.getByRole("button", { name: t.weight.removeAll }).scrollIntoViewIfNeeded();
    await check("weight-end");
    await page.getByRole("button", { name: t.weight.removeAll }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await check("weight-question");
  });
});

const courses: Record<string, Measured> = {
  one: { 0: 80.4 },
  two: { 0: 80.4, 12: 81 },
  equal: Object.fromEntries(Array.from({ length: 31 }, (_, day) => [day, 80])),
  close: Object.fromEntries(Array.from({ length: 31 }, (_, day) => [day, 80 + ((day * 7) % 11) / 10])),
  gaps: { ...everyDay(9), ...everyDay(6, 40), ...everyDay(3, 75), 60: 74 },
  heavy: Object.fromEntries(Array.from({ length: 31 }, (_, day) => [day, 390 - day * 5])),
  old: everyDay(20, 500),
};

for (const colorScheme of ["light", "dark"] as const) {
  test(`the chart can be read with little, much and odd to show, ${colorScheme}`, async ({ browser }) => {
    const { beat } = await createHousehold();
    const page = await browser.newPage({ colorScheme, locale: "de-CH", viewport: { width: 320, height: 1100 }, reducedMotion: "reduce" });
    const t = messages["de-CH"];
    await signIn({ page, t }, member);
    await expect(page).toHaveURL("/");
    for (const [name, measured] of Object.entries(courses)) {
      await weighed(beat, measured);
      await page.goto(PATH);
      const average = page.getByRole("region", { name: t.weight.average });
      if (name === "old") await expect(average.getByText(t.weight.nothing)).toBeVisible();
      else await expect(average.getByRole("img")).toBeVisible();
      const picture = async (period: string) => {
        if (process.env.SCREENS) await average.screenshot({ path: `${process.env.SCREENS}/chart-${name}-${period}-${colorScheme}.png` });
      };
      await picture("month");
      await chooseYear(page);
      if (name === "gaps") await expect(average.locator("path")).toHaveCount(3);
      await picture("year");
    }
    await page.close();
  });
}
