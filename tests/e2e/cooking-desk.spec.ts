import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { createDal, DAL_STEPS, planDinner } from "./lentil-dal";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen } from "./recipes";

// Cooking on a computer or a tablet on its side: the step in the middle, what is around it, and what it needs beside it.

test.use({
  locale: "de-CH", viewport: { width: 1440, height: 820 }, isMobile: false, hasTouch: false,
  // What a key scrolls takes a moment to get there, as on most computers, also where the system has switched that off.
  launchOptions: { args: ["--font-render-hinting=none", "--enable-smooth-scrolling"] },
});

const t = messages["de-CH"];

let kitchen: Awaited<ReturnType<typeof createKitchen>>;
let meal: string;
test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await db`update person set goals_visible = true`;
  meal = await planDinner(kitchen.ctx, {
    date: todayInZurich(), recipeId: await createDal(kitchen.ctx), eaters: [kitchen.anna, kitchen.beat], guests: 2, servingsToCook: 6,
  });
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const at = (step: number | "anrichten") => `/plan/${meal}/kochen?schritt=${step}`;
const beside = (page: Page) => page.getByRole("complementary");
const next = (page: Page) => page.getByRole("navigation").getByRole("button").last();
const boxOf = async (what: Locator) => {
  // It is in the page before it is shown.
  await expect(what).toBeVisible();
  return (await what.boundingBox())!;
};
/** The ingredients below a title, in the order in which they stand. */
const group = (page: Page, title: string) => page.getByRole("group", { name: title }).getByRole("checkbox");
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("the step has the middle of the screen, and its ingredients all of the right side", async ({ page }) => {
  await page.goto(at(2));
  const side = await boxOf(beside(page));
  expect(side).toMatchObject({ y: 0, height: 820 });
  expect(side.x + side.width).toBe(1440);
  expect(side.width).toBeGreaterThan(300);
  const text = await boxOf(page.getByText(DAL_STEPS[1]!, { exact: true }));
  const middle = text.y + text.height / 2;
  expect(middle).toBeGreaterThan(820 * 0.38);
  expect(middle).toBeLessThan(820 * 0.62);
  // As large as a button, and no longer as high as the screen.
  const button = await boxOf(next(page));
  expect(button.height).toBeLessThan(130);
  expect(button.y + button.height).toBeLessThanOrEqual(820);
  expect(await overflow(page)).toBe(0);
});

test("around a step stand the one before and the one after it", async ({ page }) => {
  const main = page.getByRole("main");
  await page.goto(at(1));
  await expect(main).not.toContainText(t.cooking.before);
  await expect(main).toContainText(`${t.cooking.after}${DAL_STEPS[1]}`);
  await page.goto(at(2));
  await expect(main).toContainText(`${t.cooking.before}${DAL_STEPS[0]}`);
  await expect(main).toContainText(`${t.cooking.after}${DAL_STEPS[2]}`);
  await page.goto(at(5));
  await expect(main).toContainText(`${t.cooking.after}${t.cooking.dishUp}`);
  // Only the step itself is read out when it changes.
  await expect(main.locator("[aria-live]")).toHaveText(`${fill(t.cooking.step, { number: 5, count: 5 })}${DAL_STEPS[4]}`);
});

test("what a step needs stands first, and everything else below it, once each", async ({ page }) => {
  await page.goto(at(1));
  await expect(group(page, t.cooking.forStep)).toHaveCount(2);
  await expect(page.getByRole("group", { name: t.cooking.forStep })).toContainText("Zwiebel");
  await expect(page.getByRole("group", { name: t.cooking.forStep })).toContainText("Rapsöl");
  await expect(group(page, t.cooking.otherIngredients)).toHaveCount(5);
  // The tick is that of the ingredient, wherever it stands.
  await group(page, t.cooking.forStep).first().check();
  await next(page).click();
  await expect(page.getByRole("group", { name: t.cooking.forStep })).toContainText("Garam Masala");
  await expect(group(page, t.cooking.forStep)).toHaveCount(1);
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  await expect(page.getByRole("group", { name: t.cooking.otherIngredients }).getByRole("checkbox", { checked: true })).toHaveCount(1);
});

test("what stands beside a step starts at its top, and the keys can scroll all of it", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  const scrolled = () => beside(page).evaluate((aside) => aside.scrollTop);
  await page.goto(`/plan/${meal}/kochen`);
  await beside(page).focus();
  await page.keyboard.press("End");
  await expect.poll(scrolled).toBeGreaterThan(0);
  await next(page).click();
  await expect(group(page, t.cooking.forStep)).toHaveCount(2);
  expect(await scrolled()).toBe(0);
  await group(page, t.cooking.otherIngredients).last().focus();
  await expect.poll(scrolled).toBeGreaterThan(0);
  await next(page).click();
  await expect(page.getByRole("group", { name: t.cooking.forStep })).toContainText("Garam Masala");
  expect(await scrolled()).toBe(0);
});

test("what still scrolls when the next step comes does not go on beside that step", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.goto(`/plan/${meal}/kochen`);
  await beside(page).focus();
  // In the page itself, since a click from here can come when the scroll is over.
  await next(page).evaluate((button) => {
    const aside = document.querySelector("aside")!;
    aside.addEventListener("scroll", () => (button as HTMLElement).click(), { once: true });
  });
  await page.keyboard.press("End");
  await expect(group(page, t.cooking.forStep)).toHaveCount(2);
  // Longer than such a scroll takes.
  await page.waitForTimeout(500);
  expect(await beside(page).evaluate((aside) => aside.scrollTop)).toBe(0);
});

test("a step that names nothing has all of them in one list", async ({ page }) => {
  const recipe = await createDal(kitchen.ctx, { steps: ["Kurz ruhen lassen.", "Alle Zutaten mischen."] });
  for (const [step, title] of [[1, t.recipe.ingredients], [2, t.cooking.forStep]] as const) {
    await page.goto(`/rezepte/${recipe}/kochen?schritt=${step}`);
    await expect(page.getByRole("group")).toHaveCount(1);
    await expect(group(page, title)).toHaveCount(7);
  }
});

test("the ingredients come with all steps beside them, and dishing up has the whole width", async ({ page }) => {
  await page.goto(`/plan/${meal}/kochen`);
  await expect(beside(page).getByRole("listitem")).toHaveText(DAL_STEPS.map((text, i) => `${i + 1}${text}`));
  await page.goto(at("anrichten"));
  await expect(page.getByLabel(t.cooking.weight)).toBeVisible();
  await expect(beside(page)).toHaveCount(0);
  // Nobody has to scroll for a plate.
  const [last, button] = [await boxOf(page.getByRole("main").getByRole("listitem").last()), await boxOf(next(page))];
  expect(last.y + last.height).toBeLessThan(button.y);
});

test("in a low window, the step comes before what is around it", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.goto(at(2));
  const text = await boxOf(page.getByText(DAL_STEPS[1]!, { exact: true }));
  expect(text.y + text.height).toBeLessThan((await boxOf(next(page))).y);
  await expect(page.getByText(t.cooking.before, { exact: true })).toBeHidden();
});

test("the keys are only mentioned where they turn a page", async ({ page, browser }) => {
  await page.goto(at(2));
  await expect(page.getByText(t.cooking.orKeys)).toBeVisible();
  await page.goto(at("anrichten"));
  await expect(page.getByText(t.cooking.orKeys)).toHaveCount(0);
  // A tablet has none.
  const context = await browser.newContext({ locale: "de-CH", viewport: { width: 1180, height: 820 }, isMobile: true, hasTouch: true, storageState: await page.context().storageState() });
  const tablet = await context.newPage();
  await tablet.goto(at(2));
  await expect(beside(tablet)).toBeVisible();
  await expect(tablet.getByText(t.cooking.orKeys)).toBeHidden();
  await context.close();
});

test("very long steps and many ingredients stay within reach", async ({ page }) => {
  const long = "Die Kokosmilch dazugiessen und offen weiterköcheln, bis das Dal sämig ist. ".repeat(13).trim();
  const recipe = await createDal(kitchen.ctx, { steps: Array.from({ length: 12 }, () => long) });
  await page.setViewportSize({ width: 1024, height: 500 });
  await page.goto(`/rezepte/${recipe}/kochen?schritt=2`);
  expect(await overflow(page)).toBe(0);
  // The button stays in sight while the step scrolls, and the last ingredient can be reached on its own.
  expect((await boxOf(next(page))).y).toBeLessThan(500);
  const last = page.getByRole("checkbox").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await page.getByText(long, { exact: true }).nth(1).scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const [after, nav] = [await boxOf(page.getByRole("main")), await boxOf(page.getByRole("navigation"))];
  expect(after.y + after.height).toBeLessThanOrEqual(nav.y + 1);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`everything can be read in the colour of every day, in the ${colorScheme}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const recipeId = await createDal(kitchen.ctx);
    for (let day = 0; day < 7; day++) {
      const id = await planDinner(kitchen.ctx, { date: addDays(mondayOf(todayInZurich()), 7 + day), recipeId, eaters: [kitchen.anna], servingsToCook: 6 });
      for (const query of ["", "?schritt=3"]) {
        await page.goto(`/plan/${id}/kochen${query}`);
        await expect(beside(page)).toBeVisible();
        await page.getByRole("checkbox").last().check();
        const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
        expect(violations.flatMap(({ nodes }) => nodes.map(({ html }) => html)), `day ${day}, ${query}`).toEqual([]);
      }
    }
  });
}

test("a phone on its side turns the page at its whole edges, as before", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(at(2));
  const button = await boxOf(next(page));
  expect(button.height).toBe(390);
  expect(button.x + button.width).toBe(844);
  await expect(beside(page)).toHaveCount(0);
  await expect(page.getByText(t.cooking.after, { exact: true })).toBeHidden();
});

test("on an upright phone, the next step stands below, and the sheet has the same groups", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(at(2));
  await expect(page.getByText(t.cooking.after, { exact: true })).toBeVisible();
  await expect(page.getByText(t.cooking.before, { exact: true })).toBeHidden();
  await page.getByRole("navigation").getByRole("button", { name: t.recipe.ingredients }).click();
  await expect(page.getByRole("dialog").getByRole("group", { name: t.cooking.forStep }).getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(7);
});
