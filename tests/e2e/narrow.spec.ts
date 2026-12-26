import { expect, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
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

/** `text` is how large the letters are that somebody has set, in percent. */
const VIEWS = [
  { name: "a phone with text at 200 %", width: 390, height: 844, text: 200 },
  { name: "a phone with text at 150 %", width: 390, height: 844, text: 150 },
  { name: "a phone zoomed to 200 %", width: 195, height: 422, text: 100 },
  { name: "a phone on its side", width: 844, height: 390, text: 100 },
  { name: "a small phone", width: 360, height: 640, text: 100 },
  { name: "a very small phone", width: 320, height: 568, text: 100 },
  { name: "a page of 260 pixels", width: 260, height: 600, text: 100 },
];

/** Controls and texts whose edges lie outside the view, or outside what holds them. */
const cutOff = (page: Page, scope: string) =>
  page.evaluate((selector) => {
    const box = document.querySelector(selector)!.getBoundingClientRect();
    const [left, right] = [Math.max(0, box.left), Math.min(innerWidth, box.right)];
    return [...document.querySelectorAll(`${selector} :is(button, a, input:not([type=radio]), label, span, h1, h2, h3, p)`)]
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ element, rect }) => !element.closest(".sr-only, [class*=not-focus-within]") && rect.width > 1 && (rect.left < left - 1 || rect.right > right + 1))
      .map(({ element }) => element.outerHTML.slice(0, 120));
  }, scope);

for (const { name, width, height, text } of VIEWS) {
  test(`the week can be used on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript((size) => {
      addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${size}%`));
    }, text);
    await page.goto(`/?woche=${monday}`);
    const isInside = async (scope: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      expect(await cutOff(page, scope)).toEqual([]);
    };
    await isInside("body");
    // What stays in sight while scrolling leaves most of it to the meals.
    const header = await page.locator("[data-week] > header").evaluate((element) => ({
      isSticky: getComputedStyle(element).position === "sticky", height: element.getBoundingClientRect().height,
    }));
    if (header.isSticky) expect(header.height).toBeLessThan(height / 5);

    const sheet = page.getByRole("dialog");
    await page.getByRole("button", { name: fill(t.week.add, { day: "Freitag" }) }).click();
    await expect(sheet.getByRole("button", { name: /Stroganoff/ }).first()).toBeAttached();
    await isInside("[role=dialog]");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Älplermagronen/ }).click();
    await expect(sheet.getByRole("button", { name: t.actions.save })).toBeVisible();
    await isInside("[role=dialog]");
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
