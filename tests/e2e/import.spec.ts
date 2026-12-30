import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";
import { fill, plural } from "@/i18n/format";
import { messages } from "@/messages";
import { createFood } from "@/server/foods";
import { getRecipe, saveIngredient, saveRecipe } from "@/server/recipes";
import { picture } from "../pictures";
import { besideApp } from "./app";
import { db } from "./db";
import { signIn } from "./household";
import { createKitchen, importRecipe, LEEK_PIE } from "./recipes";
import { preload, startServer } from "./server";

test.describe.configure({ timeout: 60_000 });
test.use({ locale: "de-CH" });

const t = messages["de-CH"];
let kitchen: Awaited<ReturnType<typeof createKitchen>>;

test.beforeEach(async ({ page }) => {
  kitchen = await createKitchen();
  await signIn({ page, t });
  await expect(page).toHaveURL("/");
});

const card = (page: Page, line: string) => page.getByRole("heading", { name: line, level: 2 });
/** Without the element in which Next.js announces a new page. */
const alertOf = (page: Page) => page.locator("main").getByRole("alert");
async function chooseFood(page: Page, typed: string, name: string) {
  await page.getByRole("combobox", { name: t.review.food }).fill(typed);
  await page.getByRole("option", { name }).first().click();
}

test("paste a recipe, sort its lines and see the macros", async ({ page }) => {
  await page.getByRole("link", { name: t.navigation.recipes }).click();
  await expect(page.getByRole("heading", { name: t.recipes.emptyTitle })).toBeVisible();
  await page.getByRole("link", { name: t.recipes.add }).click();
  await page.getByLabel(t.newRecipe.text).fill("Rührei\nZutaten für 2 Personen\n200 g Mehl\n1 Packung Petersilie\nSalz\nZubereitung\nAlles braten.");
  await page.getByRole("button", { name: t.newRecipe.read }).click();

  await expect(page).toHaveURL(/\/pruefen\?ai=off$/);
  await expect(page.getByText(t.review.aiOff)).toBeVisible();
  await expect(page.getByText(plural(t.nutrition.missing, 3, "de-CH"))).toBeVisible();

  await expect(card(page, "200 g Mehl")).toBeVisible();
  await expect(page.getByLabel(t.review.amount)).toHaveValue("200");
  // The typed word alone is no answer.
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(page.getByRole("combobox", { name: t.review.food })).toHaveAccessibleDescription(new RegExp(t.errors.foodMissing));
  await chooseFood(page, "mehl", "Mehl");
  await page.getByRole("button", { name: t.review.save }).click();

  // The next line comes by itself, takes the focus and asks for the weight that nobody knows.
  await expect(card(page, "1 Packung Petersilie")).toBeFocused();
  await chooseFood(page, "petersilie", "Petersilie");
  await page.getByLabel("Was wiegt 1 Packung in g?").fill("viel");
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(page.getByLabel("Was wiegt 1 Packung in g?")).toHaveAccessibleDescription(new RegExp(t.errors.invalidWeight));
  await page.getByLabel("Was wiegt 1 Packung in g?").fill("0,03 kg");
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(card(page, "Salz")).toBeFocused();
  await expect(page.getByText(plural(t.nutrition.missing, 1, "de-CH"))).toBeVisible();
  await page.getByRole("button", { name: t.review.noAmount, exact: true }).click();

  await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
  await page.getByRole("link", { name: t.review.toRecipe }).click();
  await expect(page.getByRole("heading", { name: "Rührei", level: 1 })).toBeVisible();
  const [recipe] = await db`select id from recipe`;
  const { perServing } = await getRecipe(kitchen.ctx, recipe!.id);
  expect(perServing!.macros.kcal).toBeGreaterThan(300);
  await expect(page.getByRole("definition").first()).toHaveText(String(Math.round(perServing!.macros.kcal)));
  await expect(page.getByText(/fehlen die Nährwerte/)).toHaveCount(0);

  await page.getByRole("link", { name: t.recipes.title, exact: true }).first().click();
  await expect(page.getByRole("link", { name: /Rührei.*kcal.*Protein/ })).toBeVisible();
  await page.getByLabel(t.recipes.search).fill("kuchen");
  await expect(page.getByRole("heading", { name: t.recipes.nothingTitle })).toBeVisible();
});

test("a suggestion is accepted with one tap, and only then counts as certain", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await page.goto(`/rezepte/${id}`);
  await expect(page.getByText(plural(t.nutrition.uncertain, 1, "de-CH"))).toBeVisible();
  await expect(page.getByText(plural(t.nutrition.missing, 2, "de-CH"))).toBeVisible();
  const source = page.getByRole("link", { name: fill(t.recipe.source, { site: "kueche.example" }) });
  await expect(source).toHaveAttribute("rel", "noreferrer noopener");
  await page.getByRole("link", { name: plural(t.recipe.review, 3, "de-CH") }).click();
  await expect(card(page, "300 g Hackfleisch")).toBeVisible();
  await page.getByRole("button", { name: t.review.accept }).click();
  await expect(card(page, "1 Packung Petersilie")).toBeFocused();
  const { ingredients, uncertain } = await getRecipe(kitchen.ctx, id);
  expect(uncertain).toBe(0);
  expect(ingredients[1]).toMatchObject({ foodName: "Rindshackfleisch", uncertain: false, grams: 300 });
});

test("the recipe says every line once, and what does not count", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await page.goto(`/rezepte/${id}`);
  const line = (text: string) => page.getByRole("listitem").filter({ hasText: text });
  await expect(line("500 g Lauch, in Ringen")).toHaveText("500 g Lauch, in Ringen");
  await expect(line("2 dl Rahm")).toHaveText(/^2 dl Rahm\d+\sg$/);
  await expect(line("Salz")).toHaveText(`Salz${t.review.noAmountText}`);
  await expect(line("Backpapier")).toHaveText(`Backpapier${t.review.ignored}`);
});

test("the list has one hint per recipe, and its short button a full name", async ({ page }) => {
  await importRecipe(kitchen.ctx, LEEK_PIE);
  await page.goto("/rezepte");
  const recipe = page.getByRole("listitem").filter({ hasText: LEEK_PIE.title });
  await expect(recipe).toContainText(plural(t.nutrition.missing, 2, "de-CH"));
  // The recipe also has a guess, which only its own page tells.
  await expect(recipe).not.toContainText(plural(t.nutrition.uncertain, 1, "de-CH"));
  const add = page.getByRole("link", { name: t.recipes.add, exact: true });
  // Beside the title, a phone has only room for a plus.
  const { width, height } = (await add.boundingBox())!;
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(add).toHaveText(t.recipes.addShort);
});

test("a line says why less is suggested than stands on the can", async ({ page }) => {
  const chickpeas = { ...LEEK_PIE.lines["2 dl Rahm"], quantity: { min: 2, max: 2 }, unit: "dose", foodName: "Kichererbsen" } as const;
  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines: { "2 Dosen Kichererbsen à 400 g": chickpeas } });
  await page.goto(`/rezepte/${id}/pruefen`);
  await expect(page.getByText(t.review.includesLiquid)).toBeVisible();
  await expect(page.getByText("Kichererbsen, gekocht · 500 g")).toBeVisible();
  await page.getByRole("button", { name: t.review.accept }).click();
  await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
  await expect(page.getByText(t.review.includesLiquid)).toHaveCount(0);
});

test("a second food in a line is named, and what the AI read into the text is asked about", async ({ page }) => {
  const line = "100 g Butter und 200 g Zucker";
  const butter = { ...LEEK_PIE.lines["500 g Lauch, in Ringen"], quantity: { min: 100, max: 100 }, foodName: "Butter", note: "und 200 g Zucker" };
  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, servings: null, lines: { [line]: butter } });
  await db`update recipe set servings_text = '6' where id = ${id}`;
  const note = page.getByText(fill(t.review.note, { note: butter.note }));
  await page.goto(`/rezepte/${id}`);
  await expect(note).toBeVisible();
  await page.goto(`/rezepte/${id}/pruefen`);
  await expect(card(page, line)).toBeVisible();
  await expect(note).toBeVisible();
  const servings = page.getByLabel(t.recipeForm.servings);
  await expect(servings).toHaveValue("6");
  await expect(servings).toHaveAccessibleDescription(fill(t.review.servingsGuess, { count: "6" }));
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toHaveCount(0);
  expect((await getRecipe(kitchen.ctx, id)).servings).toBe(6);
});

test("a weight counts for what was weighed, and an unusual one is asked about once", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines: { "1 Packung Petersilie": LEEK_PIE.lines["1 Packung Petersilie"] } });
  await page.goto(`/rezepte/${id}/pruefen`);
  await page.getByLabel("Was wiegt 1 Packung in g?").fill("30");
  await page.getByLabel(t.review.amount).fill("2");
  const weight = page.getByLabel("Was wiegen 2 Packungen in g?");
  await expect(weight).toHaveValue("");
  await weight.fill("60");
  await page.getByLabel(t.review.unit).selectOption("dose");
  await expect(page.getByLabel(/Was wiegen 2 .* in g/)).toHaveValue("");
  await page.getByLabel(t.review.unit).selectOption("packung");
  await weight.fill("60000");
  const save = page.getByRole("button", { name: t.review.save });
  await save.click();
  await expect(weight).toHaveAccessibleDescription(/Dann wiegt 1 Packung 30’000\sg/);
  // Another slip is a new question.
  await weight.fill("50000");
  await save.click();
  await expect(weight).toHaveAccessibleDescription(/Dann wiegt 1 Packung 25’000\sg/);
  await save.click();
  await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
  expect((await getRecipe(kitchen.ctx, id)).ingredients[0]!.grams).toBeCloseTo(50000);
});

test("a recipe without ingredients shows no nutrition", async ({ page }) => {
  const id = await saveRecipe(kitchen.ctx, { title: "Idee", servings: 2, steps: [] });
  await page.goto("/rezepte");
  await expect(page.getByRole("link", { name: /Idee/ })).toContainText(t.recipes.noIngredients);
  for (const path of ["", "/pruefen"]) {
    await page.goto(`/rezepte/${id}${path}`);
    await expect(page.getByText(t.nutrition.needsIngredients)).toBeVisible();
    await expect(page.getByRole("definition")).toHaveCount(0);
  }
});

test("a food of one's own needs all values, and a second look if they are all 0", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines: { "2 EL Zauberpulver": LEEK_PIE.lines["2 EL Zauberpulver"] } });
  await page.goto(`/rezepte/${id}/pruefen`);
  await page.getByRole("combobox", { name: t.review.food }).fill("zauberpulver");
  await page.getByRole("option", { name: t.review.ownFood }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(t.ownFood.name)).toHaveValue("zauberpulver");
  await dialog.getByLabel(t.ownFood.name).fill("Zauberpulver");
  for (const name of ["kcal", "protein", "fat"] as const) await dialog.getByLabel(t.goals.fields[name]).fill("0");
  await dialog.getByRole("button", { name: t.ownFood.submit }).click();
  // The browser itself asks for the empty field.
  await expect(dialog.getByLabel(t.goals.fields.carbs)).toBeFocused();
  await dialog.getByLabel(t.goals.fields.carbs).fill("0");
  await dialog.getByLabel(t.ownFood.section).selectOption("gewuerze_oel");
  await dialog.getByLabel(t.ownFood.produce.label).selectOption("yes");
  await dialog.getByRole("button", { name: t.ownFood.submit }).click();
  await expect(dialog.getByText(t.errors.zeroNutrients)).toBeVisible();
  // It is answered by the next try, also if that fails on something else.
  await dialog.getByLabel(t.ownFood.name).fill(" ");
  await dialog.getByRole("button", { name: t.ownFood.submit }).click();
  await expect(dialog.getByText(t.errors.zeroNutrients)).toHaveCount(0);
  await dialog.getByLabel(t.ownFood.name).fill("Zauberpulver");
  await dialog.getByRole("button", { name: t.ownFood.submit }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: t.review.food })).toHaveValue("Zauberpulver");
  // What was chosen has outlived the questions.
  expect((await db`select section, is_produce from food where name = 'Zauberpulver'`)[0]).toEqual({ section: "gewuerze_oel", is_produce: true });
  // Nothing to weigh, as it adds nothing.
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(page.getByRole("heading", { name: t.review.allDone })).toBeVisible();
});

test("two people at the same line: nothing is overwritten without being seen", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await page.goto(`/rezepte/${id}/pruefen`);
  await expect(card(page, "300 g Hackfleisch")).toBeVisible();
  await page.getByRole("button", { name: t.review.change }).click();
  await page.getByLabel(t.review.amount).fill("250");
  const line = (await getRecipe(kitchen.ctx, id)).ingredients[1]!;
  await saveIngredient(kitchen.ctx, id, { ...line, quantity: { min: 400, max: 400 } });
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(alertOf(page)).toHaveText(t.errors.conflict);
  await expect(page.getByText("Jetzt gespeichert: Rindshackfleisch · 400 g")).toBeVisible();
  await expect(page.getByLabel(t.review.amount)).toHaveValue("250");
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(card(page, "1 Packung Petersilie")).toBeFocused();
  expect((await getRecipe(kitchen.ctx, id)).ingredients[1]).toMatchObject({ quantity: { min: 250, max: 250 } });
});

test("after a tap, nobody hears about input that they never typed", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await page.goto(`/rezepte/${id}/pruefen`);
  await expect(card(page, "300 g Hackfleisch")).toBeVisible();
  const line = (await getRecipe(kitchen.ctx, id)).ingredients[1]!;
  await saveIngredient(kitchen.ctx, id, { ...line, quantity: { min: 400, max: 400 } });
  await page.getByRole("button", { name: t.review.accept }).click();
  await expect(alertOf(page)).toHaveText(t.errors.changedMeanwhile);
  await expect(page.getByText("Jetzt gespeichert: Rindshackfleisch · 400 g")).toBeVisible();
});

test("lines can be added, postponed and removed", async ({ page }) => {
  const id = await importRecipe(kitchen.ctx, LEEK_PIE);
  await page.goto(`/rezepte/${id}/pruefen`);
  await page.getByRole("button", { name: t.review.later }).click();
  await expect(card(page, "1 Packung Petersilie")).toBeFocused();
  await page.getByRole("button", { name: t.review.remove }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: t.review.remove }).click();
  await expect(card(page, "2 EL Zauberpulver")).toBeFocused();
  await page.getByLabel(t.review.line).fill("3 EL Olivenöl");
  await page.getByRole("button", { name: t.review.add }).click();
  await expect(card(page, "3 EL Olivenöl")).toBeFocused();
  await expect(page.getByLabel(t.review.amount)).toHaveValue("3");
  await expect(page.getByLabel(t.review.unit)).toHaveValue("el");
  // The keyboard alone is enough.
  const field = page.getByRole("combobox", { name: t.review.food });
  await field.fill("olivenöl");
  await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await field.press("Enter");
  await page.getByRole("button", { name: t.review.save }).click();
  await expect(card(page, "2 EL Zauberpulver")).toBeFocused();
  const { ingredients } = await getRecipe(kitchen.ctx, id);
  expect(ingredients.map(({ originalLine }) => originalLine)).not.toContain("1 Packung Petersilie");
  expect(ingredients.at(-1)).toMatchObject({ originalLine: "3 EL Olivenöl", status: "ok", isMissing: false });
});

test("the search for a food says that it is loading, and that no answer came", async ({ page }) => {
  await page.goto(`/rezepte/${await importRecipe(kitchen.ctx, { ...LEEK_PIE, lines: { "2 EL Zauberpulver": LEEK_PIE.lines["2 EL Zauberpulver"] } })}/pruefen`);
  await page.route(/\/rezepte\/lebensmittel/, () => {});
  const field = page.getByRole("combobox", { name: t.review.food });
  await field.fill("mehl");
  await expect(page.getByRole("status").filter({ hasText: t.loading })).toBeVisible();
  await expect(page.getByText(t.review.searchFailed)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(t.loading)).toHaveCount(0);
  // The next letter asks again.
  await page.unroute(/\/rezepte\/lebensmittel/);
  await field.fill("mehl ty");
  await expect(page.getByRole("option", { name: /^Mehl/ }).first()).toBeVisible();
});

test("a recipe is written by hand, changed, archived and brought back", async ({ page }) => {
  await page.goto("/rezepte/neu");
  await page.getByRole("link", { name: t.newRecipe.write }).click();
  await page.getByLabel(t.recipeForm.title).fill("Fladen");
  await page.getByLabel(t.recipeForm.ingredients).fill("400 g Mehl\nSalz");
  await page.getByRole("button", { name: t.recipeForm.submit }).click();
  // Without servings, that is the first question.
  await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toBeVisible();
  await page.getByLabel(t.recipeForm.servings).fill("zwei");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByLabel(t.recipeForm.servings)).toHaveAccessibleDescription(t.errors.invalidServings);
  await page.getByLabel(t.recipeForm.servings).fill("4");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByRole("heading", { name: t.review.servingsTitle })).toHaveCount(0);

  await page.getByRole("link", { name: t.review.back }).click();
  await expect(page.getByText(t.recipe.noSteps)).toBeVisible();
  await page.getByRole("link", { name: t.actions.edit }).click();
  await page.getByLabel(t.recipeForm.title).fill("Fladenbrot");
  await db`update recipe set title = 'Von Beat', version = version + 1`;
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(alertOf(page)).toHaveText(t.errors.conflict);
  await expect(page.getByText("Jetzt gespeichert: Von Beat")).toBeVisible();
  await expect(page.getByLabel(t.recipeForm.title)).toHaveValue("Fladenbrot");
  await page.getByRole("button", { name: t.actions.save }).click();
  await expect(page.getByRole("status").filter({ hasText: t.success.recipeSaved })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Fladenbrot", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: t.recipe.archive }).click();
  await expect(page.getByText(t.recipe.archived)).toBeVisible();
  const address = page.url();
  await page.goto("/rezepte");
  await expect(page.getByRole("heading", { name: t.recipes.emptyTitle })).toBeVisible();
  await page.goto(address);
  await page.getByRole("button", { name: t.recipe.restore }).click();
  await expect(page.getByText(t.recipe.archiveText)).toBeVisible();
});

test("nobody reaches the recipes and foods of another household", async ({ page, playwright, baseURL }) => {
  const [other] = await db`insert into household (name) values ('Nebenan') returning id`;
  const id = await importRecipe({ ...kitchen.ctx, householdId: other!.id, personId: kitchen.beat }, LEEK_PIE);
  for (const path of ["", "/pruefen", "/bearbeiten"]) {
    await page.goto(`/rezepte/${id}${path}`);
    await expect(page.getByRole("heading", { name: t.notFound.title })).toBeVisible();
  }
  await page.goto("/rezepte");
  await expect(page.getByText(LEEK_PIE.title)).toHaveCount(0);

  const found = async () => (await page.request.get("/rezepte/lebensmittel?q=proteinriegel")).json();
  const add = (householdId: string) => createFood({ ...kitchen.ctx, householdId }, { name: "Proteinriegel", section: "snacks", per100g });
  const per100g = { kcal: 380, protein: 33, fat: 12, carbs: 35 };
  const foreign = await add(other!.id);
  expect((await found()).map((food: { id: string }) => food.id)).not.toContain(foreign);
  const own = await add(kitchen.ctx.householdId);
  expect((await found())[0]).toMatchObject({ id: own, name: "Proteinriegel", per100g, portions: [] });
  const stranger = await playwright.request.newContext({ baseURL });
  expect((await stranger.get("/rezepte/lebensmittel?q=mehl")).status()).toBe(401);
  await stranger.dispose();
});

test.describe("links", () => {
  const APP = besideApp(1);
  test.use({ baseURL: APP });
  let web: Server;
  let respond: RequestListener;
  let stopServer = () => {};
  test.beforeAll(async () => {
    web = createServer((request, response) => respond(request, response));
    await new Promise<void>((listening) => web.listen(0, "127.0.0.1", listening));
    stopServer = await startServer(APP, {
      NODE_OPTIONS: preload("pretend-web.mjs"),
      PRETENDED_WEB_PORT: String((web.address() as AddressInfo).port),
    });
  });
  test.afterAll(() => {
    stopServer();
    web.closeAllConnections();
    web.close();
  });

  test("a page becomes a recipe with its picture, and one that fails can be pasted", async ({ page }) => {
    const jpeg = await picture(800, 600).jpeg().toBuffer();
    const recipe = {
      "@type": "Recipe", name: "Zopf", image: "/zopf.jpg", recipeYield: "1 Zopf", recipeIngredient: ["1 kg Mehl", "Salz"],
    };
    let isBlocked = true;
    respond = (request, response) => {
      if (isBlocked) return void response.writeHead(403).end();
      if (request.url === "/zopf.jpg") return void response.setHeader("content-type", "image/jpeg").end(jpeg);
      response.setHeader("content-type", "text/html");
      response.end(`<script type="application/ld+json">${JSON.stringify(recipe)}</script>`);
    };
    await page.goto("/rezepte/neu");
    const link = page.getByLabel(t.newRecipe.link);
    await link.fill("http://backen.example/zopf");
    await page.getByRole("button", { name: t.newRecipe.import }).click();
    await expect(alertOf(page)).toHaveText(t.errors.pageBlocked);
    await expect(link).toHaveValue("http://backen.example/zopf");
    await page.getByLabel(t.newRecipe.text).fill("Zopf von Hand\n1 kg Mehl");
    await page.getByRole("button", { name: t.newRecipe.read }).click();
    await expect(page).toHaveURL(/pruefen/);
    expect(await db`select source_url from recipe`).toMatchObject([{ source_url: "http://backen.example/zopf" }]);

    isBlocked = false;
    await page.goto("/rezepte/neu");
    await link.fill("http://backen.example/zopf");
    await page.getByRole("button", { name: t.newRecipe.import }).click();
    await expect(page.getByLabel(t.recipeForm.servings)).toHaveAccessibleDescription("Im Rezept steht «1 Zopf».");
    await page.getByRole("link", { name: t.review.back }).click();
    const image = page.locator("main img");
    await expect(image).toBeVisible();
    // Its place is there before the picture itself.
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(100);
  });
});
