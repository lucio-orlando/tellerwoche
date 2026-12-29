import { expect, type Locator, type Page } from "@playwright/test";
import { messages } from "@/messages";

// For what stays in sight while the page scrolls: it must not lie on what somebody is using.

/** Whether less than `enough` pixels of what has the focus can be seen, from top to bottom. Without a number, all of it has to. */
export const isHidden = (page: Page, enough = Number.MAX_SAFE_INTEGER) =>
  page.evaluate((enough) => {
    const focused = document.activeElement as HTMLElement;
    const { left, top, width, height } = focused.getBoundingClientRect();
    // A button that leads no further takes no taps, but can have the focus.
    const { pointerEvents } = focused.style;
    focused.style.pointerEvents = "auto";
    let seen = 0;
    // Without the round corners.
    for (let y = top + 4; y <= top + height - 4; y++) seen += Number(focused.contains(document.elementFromPoint(left + width / 2, y)));
    focused.style.pointerEvents = pointerEvents;
    return seen < Math.min(Math.floor(height) - 8, enough);
  }, enough);

/** Goes on with the keyboard from the first to the last one and back again, and looks at each on the way. */
export async function goThrough(page: Page, first: Locator, last: Locator, enough?: number) {
  await first.focus();
  for (const [key, end] of [["Tab", last], ["Shift+Tab", first]] as const) {
    for (let step = 1; !(await end.evaluate((one) => one === document.activeElement)); step++) {
      expect(step, "The focus never comes to the end").toBeLessThan(200);
      await page.keyboard.press(key);
      expect(await isHidden(page, enough), `${key} ${step}: ${await page.evaluate(() => document.activeElement!.outerHTML.slice(0, 90))}`).toBe(false);
    }
  }
}

/** As in the installed app on a phone without a button. */
export const addNotch = async (page: Page) =>
  (await page.context().newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 59, bottom: 34 } });

export const PLACES_TO_LOOK = [
  { name: "a phone", viewport: { width: 390, height: 844 }, hasNotch: false },
  { name: "a phone with a notch", viewport: { width: 390, height: 844 }, hasNotch: true },
  { name: "a wide screen", viewport: { width: 1280, height: 800 }, hasNotch: false },
];

/** On the low ones, the note leaves less room than some rows need. Then enough has to show to know where one is. */
export const PLACES_WITH_A_NOTE = [
  { name: "a phone", width: 390, height: 844, text: 100 },
  { name: "a low wide screen", width: 1000, height: 500, text: 100 },
  { name: "a low phone", width: 320, height: 480, text: 100, enough: 60 },
  { name: "a very small phone with text at 200 %", width: 320, height: 568, text: 200, enough: 60 },
];

/** Says on the page of the stock that the milk is used up, but nobody hears it. A note then says so on every page. */
export async function loseMilk(page: Page) {
  const t = messages["de-CH"];
  await page.route(/\/vorrat\/[0-9a-f-]{36}$/, (route) => route.abort());
  const milk = page.locator("main li").filter({ has: page.getByText("Milch", { exact: true }) });
  await milk.getByRole("button", { name: t.stock.states.out, exact: true }).press("Enter");
  await expect(page.getByRole("banner").getByRole("alert").filter({ hasText: "Milch" })).toBeVisible();
  // The page makes room for it one frame later, and nobody presses the next key that fast. Before, it says 0px.
  await expect.poll(() => page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue("--notes")))).toBeGreaterThan(0);
}
