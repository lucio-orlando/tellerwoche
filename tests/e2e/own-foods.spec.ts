import { expect, type Page, test } from "@playwright/test";
import { fill } from "@/i18n/format";
import { messages } from "@/messages";
import { createFood } from "@/server/foods";
import { db } from "./db";
import { everywhere } from "./everywhere";
import { signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { isInside, lookThrough, VIEWS } from "./views";

test.use({ locale: "de-DE" });

const t = messages["de-CH"];
const LONG = "Proteinriegel Haselnuss und dunkle Schokolade ohne Zuckerzusatz";

let bar: string;
test.beforeEach(async () => {
  const { ctx } = await createKitchen();
  await createFood(ctx, { name: "Räuchertofu", section: "fleisch_fisch", per100g: { kcal: 168, protein: 17.5, fat: 10, carbs: 1.2 } });
  bar = await createFood(ctx, { name: LONG, section: "snacks", per100g: { kcal: 380, protein: 33, fat: 12, carbs: 35 } });
  await db`truncate rate_limit`;
  const recipe = await importRecipe(ctx, LEEK_PIE);
  await db`update recipe_ingredient set food_id = ${bar} where id = (select id from recipe_ingredient where recipe_id = ${recipe} order by position limit 1)`;
});

const row = (page: Page, name: string) => page.getByRole("main").getByRole("button", { name: new RegExp(`^${name}`) });

test("an own food can be corrected, a change by somebody else is not lost silently, and an unused one can go", async ({ page }) => {
  const texts = t.scan.sheet;
  await signIn({ page, t });
  await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
  await page.goto("/einstellungen");
  await page.getByRole("link", { name: t.ownFoods.title }).click();
  await expect(row(page, "Räuchertofu")).toContainText("168 kcal pro 100 g");
  await page.getByRole("searchbox").fill("riegel");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await page.getByRole("searchbox").fill("");
  await row(page, "Räuchertofu").click();
  const sheet = page.getByRole("dialog");
  const save = () => sheet.getByRole("button", { name: t.actions.save }).click();
  const field = (name: "kcal" | "protein" | "fat" | "carbs") => sheet.getByLabel(t.goals.fields[name]);
  await expect(field("protein")).toHaveValue("17.5");
  await expect(sheet.getByText(texts.nutrientsHint)).toHaveCount(0);
  await expect(sheet.getByLabel(t.ownFood.produce.label)).toHaveValue("");
  await sheet.getByLabel(t.ownFood.produce.label).selectOption("no");

  await field("kcal").fill("");
  await save();
  await expect(field("kcal")).toBeFocused();
  await field("kcal").fill("703");
  await save();
  await expect(sheet.getByRole("alert")).toHaveText(texts.oddEnergy);
  // Another value is another question.
  await field("kcal").fill("704");
  await save();
  await expect(sheet.getByRole("alert")).toHaveText(texts.oddEnergy);
  // One that is impossible is no question.
  await field("kcal").fill("1704");
  await save();
  await expect(field("kcal")).toBeFocused();
  await expect(field("kcal")).toHaveAccessibleDescription(fill(texts.nutrientWrong, { max: 900 }));
  await field("kcal").fill("172");
  await field("protein").fill("95");
  await save();
  await expect(sheet.getByRole("alert")).toHaveText(t.errors.heavyNutrients);
  await field("protein").fill("18");
  await db`update food set name = 'Tofu geräuchert', version = version + 1 where name = 'Räuchertofu'`;
  await save();
  await expect(sheet.getByRole("alert")).toContainText("Jetzt gilt: Tofu geräuchert, Fleisch und Fisch, 168 kcal");
  await save();
  await expect(sheet).toHaveCount(0);
  await expect(row(page, "Räuchertofu")).toContainText("172 kcal pro 100 g");
  expect((await db`select kcal, protein, is_produce, version from food where name = 'Räuchertofu'`)[0]).toEqual({ kcal: 172, protein: 18, is_produce: false, version: 3 });

  await row(page, "Räuchertofu").click();
  await expect(sheet.getByLabel(t.ownFood.produce.label)).toHaveValue("no");
  await sheet.getByRole("button", { name: t.ownFoods.remove }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.ownFoods.remove }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row(page, "Räuchertofu")).toHaveCount(0);

  await row(page, LONG).click();
  await expect(sheet.getByText(t.ownFoods.used)).toBeVisible();
  await expect(sheet.getByRole("button", { name: t.ownFoods.remove })).toHaveCount(0);
});

test("the question about odd values comes once, and never about those that are saved already", async ({ page }) => {
  const texts = t.scan.sheet;
  await db`update food set kcal = 231, protein = 0, fat = 0, carbs = 0 where name = 'Räuchertofu'`;
  await signIn({ page, t });
  await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
  await page.goto("/einstellungen/lebensmittel");
  const sheet = page.getByRole("dialog");
  const save = () => sheet.getByRole("button", { name: t.actions.save }).click();
  await row(page, "Räuchertofu").click();
  await sheet.getByLabel(t.ownFood.name).fill("Rum");
  await save();
  await expect(sheet).toHaveCount(0);

  await row(page, "Rum").click();
  await sheet.getByLabel(t.goals.fields.kcal).fill("240");
  await save();
  await expect(sheet.getByRole("alert")).toHaveText(texts.oddEnergy);
  await db`update food set version = version + 1 where name = 'Rum'`;
  await save();
  await expect(sheet.getByRole("alert")).toContainText("Jetzt gilt: Rum");
  await save();
  await expect(sheet).toHaveCount(0);
  await expect(row(page, "Rum")).toContainText("240 kcal pro 100 g");
});

test("the own foods look right", async ({ browser }) => {
  test.setTimeout(400_000);
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
    await page.goto("/einstellungen");
    await page.getByRole("link", { name: t.ownFoods.title }).scrollIntoViewIfNeeded();
    await check("settings");
    await page.goto("/einstellungen/lebensmittel");
    await expect(row(page, "Räuchertofu")).toBeVisible();
    await check("own-foods");
    await row(page, LONG).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await check("own-foods-sheet");
    await sheet.getByText(t.ownFoods.used).scrollIntoViewIfNeeded();
    await check("own-foods-sheet-used");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await row(page, "Räuchertofu").click();
    await sheet.getByLabel(t.goals.fields.kcal).fill("703");
    await sheet.getByRole("button", { name: t.actions.save }).click();
    await expect(sheet.getByRole("alert")).toHaveText(t.scan.sheet.oddEnergy);
    await check("own-foods-question");
    await sheet.getByRole("button", { name: t.ownFoods.remove }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await check("own-foods-remove");
  });
  await db`truncate recipe cascade`;
  await db`delete from food where household_id is not null`;
  await everywhere(browser, async (visit) => {
    const { page, t, check } = visit;
    await signIn(visit);
    await expect(page.getByRole("navigation", { name: t.navigation.label })).toBeVisible();
    await page.goto("/einstellungen/lebensmittel");
    await expect(page.getByText(t.ownFoods.empty)).toBeVisible();
    await check("own-foods-empty");
  });
});

for (const view of VIEWS) {
  test(`nothing is cut off on ${view.name}`, async ({ page }) => {
    await lookThrough(page, view);
    await signIn({ page, t });
    await expect(page).toHaveURL("/");
    const look = async (name: string, scope: string) => {
      if (process.env.SCREENS) await page.screenshot({ path: `${process.env.SCREENS}/narrow-${name}-${view.width}-${view.text}.png`, animations: "disabled" });
      await isInside(page, scope);
    };
    await page.goto("/einstellungen/lebensmittel");
    await expect(row(page, LONG)).toBeVisible();
    await look("own-foods", "main");
    await row(page, LONG).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await look("own-foods-sheet", "[role=dialog]");
  });
}
