import { expect, type Locator, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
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

async function ask(page: Page) {
  await page.goto(`/einstellungen/personen/${people.beat}`);
  await page.getByRole("button", { name: t.person.remove }).click();
  const question = page.getByRole("alertdialog", { name: fill(t.person.removeTitle, { name: "Beat" }) });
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
