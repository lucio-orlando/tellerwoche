import { expect, type Page } from "@playwright/test";

// Small screens and large letters, for every page that has to be usable on them.

/** `text` is how large the letters are that somebody has set, in percent. */
export const VIEWS = [
  { name: "a phone with text at 200 %", width: 390, height: 844, text: 200 },
  { name: "a phone with text at 150 %", width: 390, height: 844, text: 150 },
  { name: "a phone zoomed to 200 %", width: 195, height: 422, text: 100 },
  { name: "a phone on its side", width: 844, height: 390, text: 100 },
  { name: "a small phone", width: 360, height: 640, text: 100 },
  { name: "a very small phone", width: 320, height: 568, text: 100 },
  { name: "a page of 260 pixels", width: 260, height: 600, text: 100 },
];

/**
 * Controls and texts whose edges lie outside the view, or outside what holds them. A plate of the week may, as it says
 * nothing, and so may what somebody reaches by moving a row that scrolls sideways.
 */
const cutOff = (page: Page, scope: string) =>
  page.evaluate((selector) => {
    const box = document.querySelector(selector)!.getBoundingClientRect();
    const [left, right] = [Math.max(0, box.left), Math.min(document.documentElement.clientWidth, box.right)];
    return [...document.querySelectorAll(`${selector} :is(button, a, input:not([type=radio], [aria-hidden]), label, span, h1, h2, h3, p)`)]
      .filter((element) => !element.closest(".overflow-x-auto, [data-week] :is(.bg-plate, span:has(> .bg-plate:only-child))"))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ element, rect }) => !element.closest(".sr-only, [class*=not-focus-within]") && rect.width > 1 && (rect.left < left - 1 || rect.right > right + 1))
      .map(({ element }) => element.outerHTML.slice(0, 120));
  }, scope);

/** For everything that is opened from now on. */
export async function lookThrough(page: Page, { width, height, text }: (typeof VIEWS)[number]) {
  await page.setViewportSize({ width, height });
  await page.addInitScript((size) => {
    addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = `${size}%`));
  }, text);
}

/**
 * Nothing scrolls sideways, and nothing sticks out of what `scope` selects. It does not ask for `innerWidth`: a phone
 * zooms out of a page that is too wide, and then that is as wide as the page.
 */
export async function isInside(page: Page, scope: string) {
  // A dialog may still be about to open.
  await expect(page.locator(scope).first()).toBeAttached();
  // What the server sends later is hidden until it is complete, and nothing hidden sticks out.
  await expect(page.locator("[hidden][id^='S:']")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await cutOff(page, scope)).toEqual([]);
}
