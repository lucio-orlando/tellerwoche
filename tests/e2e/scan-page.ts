import { expect, type Locator, type Page } from "@playwright/test";
import { fill } from "@/i18n/format";
import type { Messages } from "@/messages";
import type { MemberCtx } from "@/server/ctx";
import { db } from "./db";
import { foodNamed } from "./swiss-week";

/** What a household has scanned before: the name on the package, the food in it and the weight. */
export const PACKAGES = [
  ["Uncle Ben's Basmati", "Reis", 500], ["Barilla Penne Rigate", "Teigwaren", 500], ["Pelati geschält", "Pelati", 400],
  ["Haferflocken fein", "Haferflocken", 500], ["Knospe Rüebli", "Karotte", 1000], ["Zwiebeln im Netz", "Zwiebel", 1000],
  ["Festkochende Kartoffeln", "Kartoffel", 2000], ["Rote Linsen", "Rote Linsen", 500], ["Weissmehl Type 400", "Mehl", 1000],
  ["Feinkristallzucker", "Zucker", 1000], ["Pouletbrust nature", "Pouletbrust", 350], ["Ruchbrot geschnitten", "Ruchbrot", 400],
  ["Lauch gerüstet", "Lauch", 300], ["Broccoli", "Broccoli", 450], ["Champignons braun", "Champignon", 250],
] as const;

/** Of the stand-in for Open Food Facts, see pretend-open-food-facts.mjs. */
export const NEW_OATS = "7610000090012";
export const NEW_SPREAD = "7610000090029";
export const NOT_REACHED = "7610000090036";
/** Nobody knows it. */
export const UNKNOWN = "4006381333931";
export const SHOP_LABEL = "2100000012343";

/** An EAN-13 with the right check digit. */
export function codeOf(place: number): string {
  const digits = `761${String(place + 1).padStart(9, "0")}`;
  const sum = [...digits].reduce((total, digit, at) => total + Number(digit) * (at % 2 === 0 ? 1 : 3), 0);
  return digits + ((10 - (sum % 10)) % 10);
}

export async function addProduct({ householdId }: MemberCtx, code: string, name: string, food: string, grams: number | null) {
  await db`
    insert into product (household_id, code, name, food_id, package_grams)
    values (${householdId}, ${code}, ${name}, ${await foodNamed(food)}, ${grams})`;
}

export async function addPackages(ctx: MemberCtx) {
  for (const [place, [name, food, grams]] of PACKAGES.entries()) await addProduct(ctx, codeOf(place), name, food, grams);
}

/** The scan screen, as somebody without a camera uses it. */
export function scanPage(page: Page, t: Messages) {
  const line = (name: string | RegExp) =>
    page.getByRole("main").getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name, exact: typeof name === "string" }) });
  return {
    line,
    number: page.getByLabel(t.scanner.number),
    sheet: page.getByRole("dialog"),
    /** The names of all lines from top to bottom, with what is below them. */
    lines: () => page.getByRole("main").getByRole("listitem").allInnerTexts(),
    type: async (code: string) => {
      await page.getByLabel(t.scanner.number).fill(code);
      await page.keyboard.press("Enter");
    },
    /** A button of one line, whose name says which. */
    button: (action: string, name: string) => page.getByRole("button", { name: fill(t.scan.act, { action, name }), exact: true }),
    open: async () => {
      await page.goto("/scannen");
      await expect(page.getByRole("heading", { level: 1, name: t.scan.title })).toBeVisible();
    },
  };
}

/** In German, the text while it is on its way contains the one for afterwards. */
export async function isTakenBack(line: Locator, { scan }: Messages) {
  await expect(line).toContainText(scan.takenBack);
  await expect(line).not.toContainText(scan.takingBack);
}

/** What was booked of a food by scans that still count, in grams. */
export async function scansOf(food: string): Promise<number[]> {
  const rows = await db`select grams from product_scan where food_id = ${await foodNamed(food)} and taken_back_at is null order by seq`;
  return rows.map(({ grams }) => grams);
}
