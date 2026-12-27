import { expect, type Locator, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { buttonClass } from "@/ui/button";
import { createHousehold, signIn } from "./household";
import { createKitchen } from "./recipes";
import { cookbook } from "./swiss-week";

const t = messages["de-CH"];
const QUIET = "rgb(241, 239, 243)";
test.use({ locale: "de-CH" });

let people: Awaited<ReturnType<typeof createHousehold>>;
test.beforeEach(async ({ page }) => {
  people = await createHousehold();
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const boxOf = async (button: Locator) => (await button.boundingBox())!;

/** Of the words to what is behind them. Runs in the page. See-through words count as unreadable, whatever is behind. */
function contrastOf(element: Element): number {
  const luminance = (color: string) => {
    const [red, green, blue, alpha = 1] = color.match(/[\d.]+/g)!.map(Number);
    if (alpha < 1) return NaN;
    const [r, g, b] = [red!, green!, blue!].map((part) => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  let behind = element;
  while (getComputedStyle(behind).backgroundColor === "rgba(0, 0, 0, 0)") behind = behind.parentElement!;
  if (getComputedStyle(element).opacity !== "1") return 0;
  const [dark, light] = [luminance(getComputedStyle(element).color), luminance(getComputedStyle(behind).backgroundColor)].sort((a, b) => a - b);
  return (light! + 0.05) / (dark! + 0.05);
}

async function ask(page: Page) {
  await page.goto(`/einstellungen/personen/${people.beat}`);
  await page.getByRole("button", { name: t.person.remove }).click();
  const question = page.getByRole("alertdialog", { name: fill(t.person.removeTitle, { name: "Beat" }) });
  await expect(question).toBeVisible();
  // It comes in from below.
  await page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)));
  return { action: question.getByRole("button", { name: t.person.remove }), safe: question.getByRole("button", { name: t.actions.cancel }) };
}

test("a question has the safe way at the bottom, where the thumb is", async ({ page }) => {
  const { action, safe } = await ask(page);
  await expect(safe).toBeFocused();
  const [above, below] = [await boxOf(action), await boxOf(safe)];
  expect(above.y + above.height).toBeLessThan(below.y);
  expect(above.width).toBe(below.width);
});

test("on a wide screen, both ways stand side by side, and the focus goes from left to right", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { action, safe } = await ask(page);
  const [right, left] = [await boxOf(action), await boxOf(safe)];
  expect(left.x + left.width).toBeLessThan(right.x);
  expect([left.y, left.height]).toEqual([right.y, right.height]);
  await expect(safe).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(action).toBeFocused();
});

test("solid red is only inside the question, and what admins will see stands on its own", async ({ page }) => {
  await page.goto(`/einstellungen/personen/${people.beat}`);
  const opener = page.getByRole("button", { name: t.person.remove });
  const colorOf = (button: Locator, property: string) => button.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);
  await expect(opener).toHaveCSS("background-color", QUIET);
  const quiet = await colorOf(opener, "color");
  await opener.click();
  const question = page.getByRole("alertdialog");
  await expect(question.getByRole("button", { name: t.person.remove })).toHaveCSS("background-color", quiet);
  const paragraphs = fill(t.person.removeWarning, { name: "Beat" }).split("\n\n");
  expect(paragraphs).toHaveLength(3);
  expect(paragraphs[1]).toContain("Admin-Rechte");
  // As it is shown: without the right style, the empty lines are gone here.
  expect((await question.getByRole("paragraph").innerText()).split("\n\n")).toEqual(paragraphs);
});

test("what lies above the page has an edge in the dark, where it differs little from it", async ({ page }) => {
  const edgeOf = (panel: Locator) => panel.evaluate((element) => {
    const { borderTopWidth, borderTopColor, boxShadow } = getComputedStyle(element);
    return [borderTopWidth, borderTopColor, boxShadow];
  });
  const dialog = page.getByRole("alertdialog");
  await page.setViewportSize({ width: 1280, height: 800 });
  await ask(page);
  expect(await edgeOf(dialog)).toEqual(["1px", "rgba(0, 0, 0, 0)", "none"]);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await edgeOf(dialog)).toEqual(["1px", "rgb(123, 117, 131)", "none"]);
  await page.goto("/");
  await page.getByRole("button", { name: fill(t.week.add, { day: "Sonntag" }) }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await edgeOf(page.getByRole("dialog"))).toEqual(["1px", "rgb(123, 117, 131)", "none"]);
});

test("all of the header of a sheet stays in view, however much there is below it", async ({ page }) => {
  await cookbook((await createKitchen()).ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await page.getByRole("button", { name: fill(t.week.add, { day: "Sonntag" }) }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: /Lauchwähe/ })).toBeVisible();
    const meals = sheet.getByRole("group", { name: t.plan.slot }).locator("label");
    await expect(meals).toHaveCount(4);
    for (const meal of await meals.all()) await expect(meal).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
});

test.describe("on the area of a day", () => {
  // A finger has nothing to hover with.
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 800 } });

  for (const colorScheme of ["light", "dark"] as const) {
    test(`everything can be read under a pointer and while it waits, in the ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.getByRole("button", { name: fill(t.week.add, { day: "Montag" }) }).click();
      const header = page.getByRole("dialog").locator("[data-day]").first();
      await expect(header).toHaveAttribute("data-day", "0");
      const meals = header.getByRole("group", { name: t.plan.slot }).locator("label");
      // No screen has these buttons yet.
      await header.evaluate((area, looks) => {
        const row = area.appendChild(document.createElement("div"));
        row.id = "buttons";
        row.innerHTML = looks.map((look) => `<button class="${look}">Kochen</button><button aria-disabled="true" class="${look}">Kochen</button>`).join("");
      }, [buttonClass("day"), buttonClass("dayQuiet")]);
      await meals.nth(1).locator("input").evaluate((input: HTMLInputElement) => (input.disabled = true));
      const all = [...(await meals.all()), ...(await page.locator("#buttons button").all())];
      expect(all).toHaveLength(8);
      for (let day = 0; day < 7; day++) {
        await header.evaluate((area, day) => area.setAttribute("data-day", String(day)), day);
        for (const [index, one] of all.entries()) {
          await one.hover();
          if (index === 0) await expect(one).toHaveCSS("background-color", await header.evaluate((area) => getComputedStyle(area).backgroundColor));
          expect(await one.evaluate(contrastOf), `${day}, ${index}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      // What waits differs by its edge.
      const edges = await Promise.all(all.map((one) => one.evaluate((element) => getComputedStyle(element).borderTopStyle)));
      expect(edges).toEqual(["solid", "dashed", "solid", "solid", "solid", "dashed", "solid", "dashed"]);
    });
  }
});

test("forced colours tell a day that cannot be chosen from one that can", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/einkauf/check");
  const days = page.getByRole("group", { name: t.plan.day }).locator("label");
  const edges = (which: Locator) => which.evaluateAll((all) => [...new Set(all.map((one) => getComputedStyle(one).borderTopStyle))]);
  await expect(days).toHaveCount(7);
  expect(await edges(days.filter({ has: page.locator(":checked") }))).toEqual(["solid"]);
  // Before today, no list can end.
  await page.getByRole("button", { name: t.plan.earlierDays }).click();
  await page.getByRole("button", { name: t.plan.earlierDays }).click();
  await expect(days.locator("input:disabled")).toHaveCount(7);
  expect(await edges(days)).toEqual(["dashed"]);
});
