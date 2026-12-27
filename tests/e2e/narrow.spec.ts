import { expect, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { db } from "./db";
import { signIn } from "./household";
import { openMenu } from "./meal-page";
import { createKitchen } from "./recipes";
import { cookbook, planWeek } from "./swiss-week";
import { isInside, lookThrough, VIEWS } from "./views";
import { dayOf, openDay } from "./week-page";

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

for (const view of VIEWS) {
  test(`the week can be used on ${view.name}`, async ({ page }) => {
    await lookThrough(page, view);
    await page.goto(`/?woche=${monday}`);
    await isInside(page, "body");
    // What stays in sight while scrolling leaves most of it to the meals.
    const header = await page.locator("[data-week] > header").evaluate((element) => ({
      isSticky: getComputedStyle(element).position === "sticky", height: element.getBoundingClientRect().height,
    }));
    if (header.isSticky) expect(header.height).toBeLessThan(view.height / 5);

    const sheet = page.getByRole("dialog");
    await page.getByRole("button", { name: fill(t.week.add, { day: "Freitag" }) }).click();
    await expect(sheet.getByRole("button", { name: /Stroganoff/ }).first()).toBeAttached();
    await isInside(page, "[role=dialog]");
    await page.keyboard.press("Escape");
    await openDay(page, addDays(monday, 5));
    await page.getByRole("button", { name: /Älplermagronen/ }).click();
    await expect(sheet.getByRole("link", { name: t.cooking.title })).toBeVisible();
    await isInside(page, "[role=dialog]");
    await openMenu(page, t);
    await isInside(page, "[role=menu]");
    await page.keyboard.press("Escape");
    // Every control can be scrolled to and pressed.
    await sheet.getByRole("button", { name: t.plan.cookMore }).click();
    await isInside(page, "[role=dialog]");
    await sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(sheet).toHaveCount(0);
  });
}

for (const view of VIEWS) {
  test(`a week can be taken over on ${view.name}`, async ({ page }) => {
    await lookThrough(page, view);
    await page.goto(`/?woche=${addDays(monday, 7)}`);
    const picture = async (state: string) => {
      const name = `take-over-${state}-${view.width}x${view.height}-${view.text}`;
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/${name}.png`, animations: "disabled" });
    };
    const opener = page.getByRole("button", { name: t.takeOver.title });
    await opener.scrollIntoViewIfNeeded();
    await isInside(page, "body");
    await picture("empty-week");
    await opener.click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("checkbox", { name: "Dienstag" }).uncheck();
    await isInside(page, "[role=dialog]");
    await picture("sheet");
    await sheet.getByRole("button", { name: /\d Mahlzeiten übernehmen/ }).click();
    const undo = page.getByRole("button", { name: t.takeOver.undo });
    await expect(undo).toBeInViewport({ ratio: 1 });
    await expect(sheet).toHaveCount(0);
    // Until the meals have come, there is nothing to open.
    await expect(dayOf(page, addDays(monday, 7))).toContainText("Kürbissuppe");
    await openDay(page, addDays(monday, 7));
    await expect(page.locator("[data-week]").getByRole("button", { name: /Kürbissuppe/ })).toBeVisible();
    await isInside(page, "body");
    await picture("done");
    // At the start of the week, the note leaves the button free.
    await page.evaluate(() => scrollTo(0, 0));
    await picture("start");
    await expect(opener).toBeInViewport({ ratio: 1 });
    const [button, note] = [(await opener.boundingBox())!, (await page.getByRole("status").filter({ has: undo }).locator(":scope > *").boundingBox())!];
    expect(button.y + button.height).toBeLessThanOrEqual(note.y);
    await undo.click();
    await expect(page.getByText(t.takeOver.undone)).toBeVisible();
  });
}

test("today stands below the header on a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`/?woche=${monday}`);
  await page.getByRole("link", { name: t.week.today, exact: true }).click();
  const gap = () =>
    page.evaluate(() => {
      const header = document.querySelector("[data-week] > header")!.getBoundingClientRect();
      return document.querySelector("section[data-today]")!.getBoundingClientRect().top - header.bottom;
    });
  await expect(page.getByRole("heading", { level: 2, name: /heute/ })).toBeInViewport();
  await expect.poll(gap).toBeGreaterThanOrEqual(0);
});
