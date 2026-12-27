import { expect, type Page, type Route } from "@playwright/test";
import { messages } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { db } from "./db";
import { itemNamed, startList, sunday } from "./shopping";
import { foodNamed } from "./swiss-week";

/** How to find things on the shopping list, in German. */
export const API = "**/api/shopping";
export const line = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`^${name}(?!\\p{L})`, "u") });
export const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
export const details = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`mehr zu ${name}`, "i") });
/** The buttons that show only one day, and one of them, such as that of "Donnerstag". */
export const dayButtons = (page: Page) => page.getByRole("group", { name: messages["de-CH"].shopping.onlyOneDay }).getByRole("button");
export const dayButton = (page: Page, day: string) => dayButtons(page).and(page.getByRole("button", { name: new RegExp(`^${day}`) }));
export const sheet = (page: Page) => page.getByRole("dialog");
export const alert = (page: Page) => page.getByRole("alert").filter({ hasText: /./ });
export const place = (page: Page, name: string) => line(page, name).evaluate((element) => element.getBoundingClientRect().top + scrollY);

export async function openList(page: Page, ctx: MemberCtx, notes: string[] = []) {
  await startList(ctx, sunday, notes);
  await page.goto("/einkauf");
  await expect(line(page, "Lauch")).toBeVisible();
}

export const saved = (ctx: MemberCtx, text: string, state: string) => expect.poll(async () => (await itemNamed(ctx, text)).state).toBe(state);

/** What was booked as bought of a food and still counts, in grams. */
export async function bookedOf(food: string) {
  const rows = await db`select grams from stock_change where food_id = ${await foodNamed(food)} and reason = 'bought' and voided_at is null`;
  return rows.map(({ grams }) => Math.round(grams));
}

/** Changes of the list. What asks for it goes on as usual. */
export const posts = (handle: (route: Route) => Promise<void>) => (route: Route) =>
  route.request().method() === "POST" ? handle(route) : route.fallback();
export const gets = (handle: (route: Route) => Promise<void>) => (route: Route) =>
  route.request().method() === "GET" ? handle(route) : route.fallback();
