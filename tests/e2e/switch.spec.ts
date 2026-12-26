import { expect, type Page, test } from "@playwright/test";
import { messages } from "@/messages";
import { db } from "./db";
import { createHousehold, signIn } from "./household";

const t = messages.en;
const GOALS = "/einstellungen/ziele";

let anna: string;
test.beforeEach(async ({ page }) => {
  ({ anna } = await createHousehold());
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const setVisible = (isVisible: boolean) => db`update person set goals_visible = ${isVisible} where id = ${anna}`;
const isVisible = async () => (await db`select goals_visible from person where id = ${anna}`)[0]!.goals_visible as boolean;
const toggle = (page: Page) => page.getByRole("switch");
/** From then on, React answers for what the page shows. */
const started = (page: Page) =>
  page.waitForFunction(() => {
    const element = document.querySelector("[role=switch]");
    return element && Object.keys(element).some((key) => key.startsWith("__react"));
  });

// Whether the household sees the goals is private. So the switch must never show anything but what is saved.

test("a press before the scripts have arrived changes neither the switch nor what is saved", async ({ page }) => {
  await setVisible(true);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(GOALS, { waitUntil: "commit" });
  await toggle(page).click();
  release();
  await started(page);
  expect(await isVisible()).toBe(true);
  await expect(toggle(page)).toBeChecked();
  // And now it works.
  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();
  await expect.poll(isVisible).toBe(false);
});

test("going back shows what is saved by now, not what the switch showed before", async ({ page }) => {
  await setVisible(false);
  await page.goto(GOALS);
  await started(page);
  await toggle(page).click();
  await expect.poll(isVisible).toBe(true);
  await page.goto("/rezepte");
  await setVisible(false);
  await page.goBack();
  await expect(page).toHaveURL(GOALS);
  await started(page);
  await expect(toggle(page)).not.toBeChecked();
});

test("the enter key and the space bar both turn it", async ({ page }) => {
  await setVisible(false);
  await page.goto(GOALS);
  await started(page);
  await toggle(page).press("Enter");
  await expect(toggle(page)).toBeChecked();
  await expect.poll(isVisible).toBe(true);
  await toggle(page).press("Space");
  await expect(toggle(page)).not.toBeChecked();
  await expect.poll(isVisible).toBe(false);
});
