import { expect, type Locator, type Page } from "@playwright/test";

// For what stays in sight while the page scrolls: it must not lie on what somebody is using.

/** Whether something lies on what has the focus. */
export const isHidden = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement as HTMLElement;
    const { left, top, width, height } = focused.getBoundingClientRect();
    // A button that leads no further takes no taps, but can have the focus.
    const { pointerEvents } = focused.style;
    focused.style.pointerEvents = "auto";
    const isHidden = [top + 4, top + height - 4].some((y) => !focused.contains(document.elementFromPoint(left + width / 2, y)));
    focused.style.pointerEvents = pointerEvents;
    return isHidden;
  });

/** Goes on with the keyboard from the first to the last one and back again, and looks at each on the way. */
export async function goThrough(page: Page, first: Locator, last: Locator) {
  await first.focus();
  for (const [key, end] of [["Tab", last], ["Shift+Tab", first]] as const) {
    for (let step = 1; !(await end.evaluate((one) => one === document.activeElement)); step++) {
      expect(step, "The focus never comes to the end").toBeLessThan(200);
      await page.keyboard.press(key);
      expect(await isHidden(page), `${key} ${step}: ${await page.evaluate(() => document.activeElement!.outerHTML.slice(0, 90))}`).toBe(false);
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
