import { expect, type Locator, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { createHousehold, signIn } from "./household";

const t = messages["de-CH"];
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
  await expect(opener).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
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
