import { expect, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
import { isInside, narrow, VIEWS } from "./narrow";
import { createKitchen } from "./recipes";
import { cookbook, planWeek } from "./swiss-week";

test.describe.configure({ timeout: 90_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const monday = addDays(mondayOf(todayInZurich()), 7);

test.beforeEach(async ({ page }) => {
  const kitchen = await createKitchen();
  await db`update person set goal_kcal = 2000, goal_protein = 100, goals_visible = true`;
  const recipes = await cookbook(kitchen.ctx);
  await planWeek(kitchen, recipes, monday);
  await planWeek(kitchen, recipes, mondayOf(todayInZurich()));
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

for (const { name, width, height, text } of VIEWS) {
  test(`the week can be used on ${name}`, async ({ page }) => {
    await narrow(page, { width, height, text });
    await page.goto(`/?woche=${monday}`);
    await isInside(page, "body");
    // What stays in sight while scrolling leaves most of it to the meals.
    const header = await page.locator("[data-week] > header").evaluate((element) => ({
      isSticky: getComputedStyle(element).position === "sticky", height: element.getBoundingClientRect().height,
    }));
    if (header.isSticky) expect(header.height).toBeLessThan(height / 5);

    const sheet = page.getByRole("dialog");
    await page.getByRole("button", { name: fill(t.week.add, { day: "Freitag" }) }).click();
    await expect(sheet.getByRole("button", { name: /Stroganoff/ }).first()).toBeAttached();
    await isInside(page, "[role=dialog]");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Älplermagronen/ }).click();
    await expect(sheet.getByRole("button", { name: t.actions.save })).toBeVisible();
    await isInside(page, "[role=dialog]");
    // Every control can be scrolled to and pressed.
    await sheet.getByRole("button", { name: t.plan.cookMore }).click();
    await sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(sheet).toHaveCount(0);
  });
}

test("today stands below the header on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/");
  await page.getByRole("link", { name: t.week.today, exact: true }).click();
  const gap = () =>
    page.evaluate(() => {
      const header = document.querySelector("[data-week] > header")!.getBoundingClientRect();
      const title = [...document.querySelectorAll("section h2")].find((heading) => heading.textContent!.startsWith("Heute"))!;
      return title.closest("section")!.getBoundingClientRect().top - header.bottom;
    });
  await expect.poll(gap).toBeGreaterThanOrEqual(0);
});
