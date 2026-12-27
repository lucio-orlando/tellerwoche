import { expect, type Page } from "@playwright/test";
import { dateOf, weekdayOf } from "@/domain/dates";

/** The band or the column of a day in the week that is open, in every language. */
export const dayOf = (page: Page, date: string) => page.locator(`[data-week] section[data-day="${weekdayOf(dateOf(date))}"]`);

/** What opens and closes the band of a day on a phone. An empty day from today on has nothing to open, and neither has a column. */
export const toggleOf = (page: Page, date: string) => dayOf(page, date).getByRole("heading", { level: 2 }).getByRole("button");

/** Opens the band of a day, so that its meals can be reached, unless it is open. */
export async function openDay(page: Page, date: string) {
  // Behind a sheet, nobody finds the days.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(dayOf(page, date)).toBeVisible();
  const toggle = toggleOf(page, date);
  await expect(async () => {
    // Its last meal can go a moment later, also between two of these lines.
    if ((await toggle.count()) === 0) return;
    if ((await toggle.getAttribute("aria-expanded", { timeout: 500 })) === "false") await toggle.click({ timeout: 2_000 });
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 500 });
  }).toPass();
}
