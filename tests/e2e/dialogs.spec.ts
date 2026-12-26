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
