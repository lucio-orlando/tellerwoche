import { expect, type Page } from "@playwright/test";
import type { messages } from "@/messages";

type Texts = (typeof messages)[keyof typeof messages];

/** What somebody seldom does with a stored meal lies behind three dots in its sheet. */
export async function openMenu(page: Page, t: Texts) {
  await page.getByRole("dialog").getByRole("button", { name: t.plan.menu }).click();
  await expect(page.getByRole("menu")).toBeVisible();
}

/** Opens the menu of the open meal and chooses something there. */
export async function chooseInMenu(page: Page, t: Texts, name: string) {
  await openMenu(page, t);
  await page.getByRole("menuitem", { name, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}
