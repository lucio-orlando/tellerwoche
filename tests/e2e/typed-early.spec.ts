import { expect, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { signIn } from "./household";
import { createKitchen } from "./recipes";
import { startList } from "./shopping";
import { cookbook } from "./swiss-week";

// On a slow connection, somebody can see a page and type into it before its scripts are there.

test.use({ locale: "de-CH" });

const t = messages["de-CH"];
const press = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name, exact: true }).click();

const FIELDS: { path: string; field: string; typed: string; counts: (page: Page) => Promise<void> }[] = [
  {
    path: "/vorrat",
    field: t.stock.search,
    typed: "Omas Granola",
    counts: (page) => expect(page.getByText(fill(t.stock.nothingFound, { search: "Omas Granola" }))).toBeVisible(),
  },
  { path: "/rezepte", field: t.recipes.search, typed: "Fondue", counts: (page) => expect(page).toHaveURL(/suche=Fondue/) },
  {
    path: "/einkauf",
    field: t.shopping.add,
    typed: "Kerzen",
    counts: async (page) => {
      await press(page, t.shopping.addSubmit);
      await expect(page.getByRole("main").getByText("Kerzen")).toBeVisible();
    },
  },
  {
    path: "/scannen",
    field: t.scanner.number,
    typed: "7610000000000",
    counts: (page) => expect(page.getByLabel(t.scanner.number)).toHaveAccessibleDescription(new RegExp(t.scanner.numberProblems.mistyped)),
  },
  {
    path: "/einstellungen/gewicht",
    field: t.weight.field,
    typed: "71.5",
    counts: async (page) => {
      await press(page, t.actions.save);
      await expect(page.getByRole("main").getByRole("listitem").filter({ hasText: "71.5" })).toBeVisible();
    },
  },
];

test.beforeEach(async ({ page }) => {
  const { ctx } = await createKitchen();
  await cookbook(ctx);
  await startList(ctx);
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

for (const { path, field, typed, counts } of FIELDS) {
  test(`what is typed on ${path} before the scripts are there counts as well`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/_next/static/chunks/*.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(path, { waitUntil: "commit" });
    // The shopping list has one for phones and one for wide screens.
    await page.getByLabel(field, { exact: true }).filter({ visible: true }).fill(typed);
    release();
    await counts(page);
  });
}
