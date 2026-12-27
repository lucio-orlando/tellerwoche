import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ZodError } from "zod";
import foods from "../../data/foods.json";
import { db } from "@/db/client";
import { food, foodName, foodPortion } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { recipeIngredient } from "@/db/schema/recipes";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createFood, getPortions, matchFood } from "@/server/foods";
import {
  archiveRecipe,
  createRecipe,
  getRecipe,
  listRecipes,
  type NewLine,
  removeIngredient,
  restoreRecipe,
  saveIngredient,
  saveRecipe,
} from "@/server/recipes";
import { startDatabase, whileLocked } from "./auth-helpers";

const NOBODY = "00000000-0000-4000-8000-000000000000";

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let onion: string;
let flour: string;
let parsley: string;
let oregano: string;

beforeAll(async () => {
  database = await startDatabase();
  await seedFoods(foods as FoodData);
  [onion, flour, parsley, oregano] = (await Promise.all(["Zwiebel", "Mehl", "Petersilie", "Oregano"].map(idOf))) as [string, string, string, string];
});
afterAll(() => database.stop());
beforeEach(async () => {
  await db.delete(household);
  [home, neighbours] = [await memberOfNewHousehold(), await memberOfNewHousehold()];
});

async function memberOfNewHousehold(): Promise<MemberCtx> {
  const [added] = await db.insert(household).values({ name: "Zuhause" }).returning();
  return { userId: NOBODY, personId: NOBODY, sessionId: NOBODY, role: "member", locale: null, language: "de-CH", householdId: added!.id };
}
async function idOf(name: string) {
  const [found] = await db.select({ id: food.id }).from(food).where(and(eq(food.name, name), isNull(food.householdId)));
  return found!.id;
}

const one = (amount: number) => ({ min: amount, max: amount });
const line = (originalLine: string, parts: Partial<NewLine> = {}): NewLine => ({
  originalLine, quantity: null, unit: null, foodWord: null, foodId: null, note: null, status: "unresolved", uncertain: false, ...parts,
});
const RECIPE = { title: "Zwiebelkuchen", servings: 4, steps: ["Backen."] };
const create = (lines: NewLine[] = [], recipe: Partial<Parameters<typeof createRecipe>[1]> = {}, ctx = home) =>
  createRecipe(ctx, { ...RECIPE, servingsText: null, sourceUrl: null, imageId: null, ...recipe }, lines);
const answer = { quantity: null, unit: null, foodId: null, status: "ok" as const };
const only = async (id: string) => (await getRecipe(home, id)).ingredients[0]!;

describe("nutrition", () => {
  const lines = () => [
    line("400 g Mehl", { quantity: one(400), unit: "g", foodId: flour, status: "ok" }),
    line("2–3 Zwiebeln", { quantity: { min: 2, max: 3 }, foodId: onion, status: "ok", uncertain: true }),
    line("1 TL Oregano", { quantity: one(1), unit: "tl", foodId: oregano, status: "ok" }),
    line("Salz", { status: "to_taste" }),
    line("Backpapier", { status: "ignored" }),
    line("etwas Unbekanntes"),
    line("1 Packung Petersilie", { quantity: one(1), unit: "packung", foodId: parsley, status: "ok" }),
  ];

  test("is calculated from the lines, says what is missing and what is not confirmed", async () => {
    const recipe = await getRecipe(home, await create(lines()));
    const [first, second, spice, , , unknown, packet] = recipe.ingredients;
    expect(first).toMatchObject({ foodName: "Mehl", grams: 400, status: "ok", uncertain: false, isMissing: false });
    // The middle of the range, with what an onion weighs.
    expect(second).toMatchObject({ foodName: "Zwiebel", quantity: { min: 2, max: 3 }, uncertain: true, isMissing: false });
    expect(second!.grams).toBeCloseTo(2.5 * (await getPortions(home, onion)).find(({ unit }) => unit === "stueck")!.grams);
    // A spice without values needs no weight.
    expect(spice).toMatchObject({ grams: null, status: "ok", isMissing: false });
    expect([unknown!.isMissing, packet!.isMissing]).toEqual([true, true]);
    expect(recipe).toMatchObject({ uncertain: 1, total: { missing: 2 }, perServing: { missing: 2 } });
    expect(recipe.total.macros.kcal).toBeCloseTo(4 * 344 + (second!.grams! / 100) * 39);
    expect(recipe.perServing!.macros.kcal).toBeCloseTo(recipe.total.macros.kcal / 4);
  });

  test("without servings, there is none per serving until somebody enters them", async () => {
    const id = await create(lines(), { servings: null, servingsText: "1 Kuchen" });
    const recipe = await getRecipe(home, id);
    expect(recipe).toMatchObject({ servings: null, servingsText: "1 Kuchen", perServing: null });
    expect(await listRecipes(home)).toMatchObject([{ servings: null, perServing: null, hasIngredients: true }]);
    await saveRecipe(home, { ...recipe, servings: 8 });
    expect((await getRecipe(home, id)).perServing!.macros.kcal).toBeCloseTo(recipe.total.macros.kcal / 8);
  });
});

describe("what is in a serving", () => {
  const lines = () => [
    line("400 g Mehl", { quantity: one(400), unit: "g", foodId: flour, status: "ok" }),
    line("500 g Zwiebeln", { quantity: one(500), unit: "g", foodId: onion, status: "ok" }),
    line("Oregano", { foodId: oregano, status: "ok" }),
    line("Salz", { status: "to_taste" }),
    line("Backpapier", { status: "ignored" }),
  ];

  test("is measured from the foods of its lines", async () => {
    const { measures, perServing } = await getRecipe(home, await create(lines()));
    const { protein, kcal } = perServing!.macros;
    expect(measures.protein).toEqual({ value: Math.round((400 * protein) / kcal), grams: expect.closeTo(protein) });
    expect(measures.kcal).toEqual({ value: Math.round(kcal), grams: null });
    expect(measures.produce).toEqual({ value: 125, grams: 125 });
    expect(measures.fibre).toMatchObject({ value: expect.any(Number) });
    expect(measures.saturatedFat).toMatchObject({ value: expect.any(Number) });
  });

  test("is not known with an open line, and only partly with an own food without fibre", async () => {
    const open = await getRecipe(home, await create([...lines(), line("etwas Unbekanntes")]));
    for (const measure of Object.values(open.measures)) expect(measure).toEqual({ gap: "values", lines: 1 });
    const cream = await createFood(home, { name: "Rahm vom Hof", section: "milch_eier", per100g: { kcal: 340, protein: 2, fat: 35, carbs: 3 } });
    const known = await getRecipe(home, await create([...lines(), line("1 dl Rahm", { quantity: one(100), unit: "g", foodId: cream, status: "ok" })]));
    expect(known.measures).toMatchObject({
      protein: { value: expect.any(Number) }, produce: { value: 125 }, fibre: { gap: "values", lines: 1 }, saturatedFat: { gap: "values", lines: 1 },
    });
  });
});

describe("answering a line", () => {
  test("a corrected food is certain, and remembered for the next recipe", async () => {
    const id = await create([line("300 g Hack", { quantity: one(300), unit: "g", foodWord: "Hack", foodId: onion, status: "ok", uncertain: true })]);
    const before = await only(id);
    await saveIngredient(home, id, { ...before, ...answer, quantity: one(300), unit: "g", foodId: flour });
    expect(await only(id)).toMatchObject({ foodId: flour, uncertain: false, version: before.version + 1, originalLine: "300 g Hack" });
    expect(await matchFood(home, "Hack")).toEqual({ foodId: flour, confidence: "confirmed" });
    expect(await matchFood(neighbours, "Hack")).not.toMatchObject({ foodId: flour });
  });

  test("without a word from the AI, the name in the line is remembered", async () => {
    const id = await create([line("2 EL Zauberpulver, gesiebt")]);
    await saveIngredient(home, id, { ...(await only(id)), ...answer, quantity: one(2), unit: "el", foodId: flour });
    expect(await matchFood(home, "Zauberpulver")).toEqual({ foodId: flour, confidence: "confirmed" });
  });

  test("a weight is remembered for one unit of the food, in every recipe", async () => {
    const lines = [line("2 Packungen Petersilie", { quantity: one(2), unit: "packung", foodId: parsley, status: "ok" })];
    const [id, other] = [await create(lines), await create(lines)];
    await saveIngredient(home, id, { ...(await only(id)), status: "ok", grams: 60 });
    expect(await getPortions(home, parsley)).toContainEqual({ unit: "packung", grams: 30 });
    expect((await only(id)).grams).toBeCloseTo(60);
    expect((await only(other)).grams).toBeCloseTo(60);
    expect(await getPortions(neighbours, parsley)).not.toContainEqual({ unit: "packung", grams: 30 });
  });

  test("the list says when a recipe has no ingredients, as 0 kcal would look like a value", async () => {
    await saveRecipe(home, { title: "Idee", servings: 2, steps: [] });
    expect(await listRecipes(home)).toMatchObject([{ title: "Idee", hasIngredients: false }]);
  });

  test.each([
    ["over 5 kg for one piece", "packung", 6000],
    ["over 5 g for a millilitre", "dl", 600],
    ["more than 5 times the stored weight", "bund", 151],
    ["less than a fifth of it", "bund", 5],
  ] as const)("a weight %s is asked about once, before it counts in all recipes", async (_name, unit, grams) => {
    const id = await create([line("1 Petersilie", { quantity: one(1), unit, foodId: parsley, status: "ok" })]);
    const change = { ...(await only(id)), status: "ok", grams } as const;
    const before = await getPortions(home, parsley);
    await expect(saveIngredient(home, id, change)).rejects.toMatchObject({ name: "UnusualWeightError", unit, grams });
    expect([await getPortions(home, parsley), (await only(id)).version]).toEqual([before, 1]);
    await saveIngredient(home, id, { ...change, isWeightSure: true });
    expect((await only(id)).grams).toBeCloseTo(grams);
  });

  test("a weight without an amount becomes the amount", async () => {
    const id = await create([line("Petersilie")]);
    await saveIngredient(home, id, { ...(await only(id)), ...answer, foodId: parsley, grams: 15 });
    expect(await only(id)).toMatchObject({ quantity: one(15), unit: "g", grams: 15, isMissing: false });
  });

  test("a weight that comes with grams changes nothing", async () => {
    const id = await create([line("200 g Mehl")]);
    await saveIngredient(home, id, { ...(await only(id)), ...answer, quantity: one(200), unit: "g", foodId: flour, grams: 5 });
    expect((await only(id)).grams).toBe(200);
    expect(await db.select().from(foodPortion).where(eq(foodPortion.householdId, home.householdId))).toEqual([]);
  });

  test("not counted means no food, and to taste may have one", async () => {
    const id = await create([line("Backpapier"), line("Oregano")]);
    const [paper, spice] = (await getRecipe(home, id)).ingredients;
    await saveIngredient(home, id, { ...paper!, foodId: flour, status: "ignored" });
    await saveIngredient(home, id, { ...spice!, foodId: oregano, status: "to_taste" });
    const recipe = await getRecipe(home, id);
    expect(recipe.ingredients).toMatchObject([
      { status: "ignored", foodId: null, uncertain: false },
      { status: "to_taste", foodName: "Oregano" },
    ]);
    expect(recipe.total.missing).toBe(0);
    expect(await matchFood(home, "Backpapier")).toBeNull();
  });

  test("without a food, a line stays open", async () => {
    const id = await create([line("3 Dinge")]);
    await saveIngredient(home, id, { ...(await only(id)), ...answer, quantity: one(3) });
    expect(await only(id)).toMatchObject({ status: "unresolved", quantity: one(3), isMissing: true });
  });

  test("new lines come last, also when two people add one at the same moment", async () => {
    const id = await create([line("1 Ei")]);
    const add = (originalLine: string) => saveIngredient(home, id, { ...answer, originalLine, status: "unresolved" });
    let both: Promise<unknown> | undefined;
    await whileLocked(sql`select 1 from recipe for update`, async (waiting) => {
      both = Promise.all([add("Salz"), add("Pfeffer")]);
      await waiting(2);
    });
    await both;
    const positions = await db.select({ position: recipeIngredient.position }).from(recipeIngredient).orderBy(recipeIngredient.position);
    expect(positions.map(({ position }) => position)).toEqual([0, 1, 2]);
  });

  test("a new line that is sent again is there once, also at the same moment", async () => {
    const id = await create();
    const newId = crypto.randomUUID();
    const add = (recipeId = id) => saveIngredient(home, recipeId, { ...answer, originalLine: "2 Eier", status: "unresolved", newId });
    await whileLocked(sql`select 1 from recipe where id = ${id} for update`, async (waiting) => {
      const both = [add(), add()];
      await waiting(2);
      void Promise.all(both);
    });
    expect(await add()).toBe(newId);
    expect((await getRecipe(home, id)).ingredients).toMatchObject([{ id: newId, originalLine: "2 Eier", version: 1 }]);
    // The ID belongs to a line of another recipe, which must not look as if it were in this one.
    const other = await create();
    await expect(add(other)).rejects.toThrow(NotFoundError);
    expect((await getRecipe(home, other)).ingredients).toEqual([]);
  });

  test("the wording can only be changed where it does not come from a website", async () => {
    const [own, imported] = [await create([line("1 Ei")]), await create([line("1 Ei")], { sourceUrl: "https://kueche.example/" })];
    for (const id of [own, imported]) await saveIngredient(home, id, { ...(await only(id)), originalLine: "2 Eier" });
    expect([(await only(own)).originalLine, (await only(imported)).originalLine]).toEqual(["2 Eier", "1 Ei"]);
  });

  test("control characters and line breaks do not survive", async () => {
    const id = await create();
    await saveIngredient(home, id, { ...answer, originalLine: "1\0 Ei\n<b>roh</b>\u202e" });
    expect((await only(id)).originalLine).toBe("1 Ei <b>roh</b>");
  });

  test.each([
    { originalLine: " " },
    { originalLine: "x".repeat(501) },
    { quantity: { min: 0, max: 1 } },
    { quantity: { min: 3, max: 2 } },
    { quantity: { min: 1, max: Infinity } },
    { grams: 0 },
    { unit: "cup" as never },
    { foodId: "x" },
  ])("%j is refused", async (wrong) => {
    const id = await create([line("1 Ei")]);
    await expect(saveIngredient(home, id, { ...(await only(id)), ...wrong })).rejects.toThrow(/./);
    expect(await only(id)).toMatchObject({ version: 1 });
  });

  test("if remembering fails, the line stays as it was", async () => {
    const id = await create([line("1 Ei")]);
    await db.execute(sql`alter table food_name add constraint broken check (false) not valid`);
    try {
      await expect(saveIngredient(home, id, { ...(await only(id)), ...answer, foodId: flour })).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table food_name drop constraint broken`);
    }
    expect(await only(id)).toMatchObject({ version: 1, status: "unresolved" });
  });
});

describe("two people at once", () => {
  test("the second change of a recipe is refused, and nothing is overwritten", async () => {
    const id = await create();
    const opened = await getRecipe(home, id);
    await saveRecipe(home, { ...opened, title: "Von Anna" });
    await expect(saveRecipe(home, { ...opened, title: "Von Beat" })).rejects.toThrow(ConflictError);
    expect(await getRecipe(home, id)).toMatchObject({ title: "Von Anna", version: 2 });
  });

  test("the same change once more is saved already, whoever has sent it", async () => {
    const id = await create();
    const opened = await getRecipe(home, id);
    const change = { ...opened, title: "Kuchen", servings: null, steps: ["Rüsten.", "Backen."] };
    await saveRecipe(home, change);
    expect(await saveRecipe(home, change)).toBe(id);
    expect(await getRecipe(home, id)).toMatchObject({ title: "Kuchen", version: 2 });
    for (const other of [{ servings: 4 }, { steps: ["Backen.", "Rüsten."] }, { title: "kuchen" }]) {
      await expect(saveRecipe(home, { ...change, ...other })).rejects.toThrow(ConflictError);
    }
  });

  test("the second answer to the same line is refused, but other lines are independent", async () => {
    const id = await create([line("1 Ei"), line("Salz")]);
    const [egg, salt] = (await getRecipe(home, id)).ingredients;
    await saveIngredient(home, id, { ...egg!, status: "ignored" });
    await expect(saveIngredient(home, id, { ...egg!, status: "to_taste" })).rejects.toThrow(ConflictError);
    await expect(removeIngredient(home, id, egg!)).rejects.toThrow(ConflictError);
    await saveIngredient(home, id, { ...salt!, status: "to_taste" });
    expect((await getRecipe(home, id)).ingredients).toMatchObject([{ status: "ignored" }, { status: "to_taste" }]);
  });

  test("a line that somebody removed is not found", async () => {
    const id = await create([line("1 Ei")]);
    const egg = await only(id);
    await removeIngredient(home, id, egg);
    await expect(saveIngredient(home, id, { ...egg, status: "ignored" })).rejects.toThrow(NotFoundError);
    expect((await getRecipe(home, id)).ingredients).toEqual([]);
  });

  test("a change needs the version it is based on", async () => {
    const id = await create([line("1 Ei")]);
    await expect(saveRecipe(home, { ...RECIPE, id })).rejects.toThrow(/version/);
    await expect(saveIngredient(home, id, { ...(await only(id)), version: undefined })).rejects.toThrow(/version/);
  });
});

describe("the list", () => {
  test("holds the newest first and finds parts of titles in any case and order", async () => {
    for (const title of ["Rüeblikuchen", "Lauchwähe 100%", "Kuchen mit Lauch"]) await create([], { title });
    const titles = async (search?: string) => (await listRecipes(home, search)).map(({ title }) => title);
    expect(await titles()).toEqual(["Kuchen mit Lauch", "Lauchwähe 100%", "Rüeblikuchen"]);
    expect(await titles(" LAUCH kuchen ")).toEqual(["Kuchen mit Lauch"]);
    expect(await titles("rüebli")).toEqual(["Rüeblikuchen"]);
    expect(await titles("%")).toEqual(["Lauchwähe 100%"]);
    expect(await titles("_")).toEqual([]);
    expect(await titles("x".repeat(100_000))).toEqual([]);
    // The database cannot compare it, and the page never sends it.
    await expect(listRecipes(home, "Lauch\u0000")).rejects.toThrow(ZodError);
  });

  test("an archived recipe leaves it, but stays readable and can come back", async () => {
    const id = await create();
    await archiveRecipe(home, id);
    expect(await listRecipes(home)).toEqual([]);
    expect(await getRecipe(home, id)).toMatchObject({ title: "Zwiebelkuchen", isArchived: true });
    await restoreRecipe(home, id);
    expect(await listRecipes(home)).toMatchObject([{ id }]);
  });
});

test.each([
  ["title", { title: " " }],
  ["title", { title: "x".repeat(201) }],
  ["servings", { servings: 0 }],
  ["servings", { servings: 2.5 }],
  ["servings", { servings: 1000 }],
  ["steps", { steps: Array(101).fill("Rühren.") }],
  ["steps", { steps: ["x".repeat(2001)] }],
])("a wrong %s is refused", async (field, wrong) => {
  await expect(saveRecipe(home, { ...RECIPE, ...wrong })).rejects.toMatchObject({
    issues: [expect.objectContaining({ path: expect.arrayContaining([field]) })],
  });
});

test("a recipe can be written without ingredients, and empty steps are left out", async () => {
  const id = await saveRecipe(home, { title: " Tee\n ", servings: null, steps: ["", " Kochen. "] });
  expect(await getRecipe(home, id)).toMatchObject({ title: "Tee", servings: null, steps: ["Kochen."], ingredients: [], perServing: null });
});

describe("another household", () => {
  test("finds nothing, and changes nothing", async () => {
    const id = await create([line("1 Ei")]);
    const egg = await only(id);
    const opened = await getRecipe(home, id);
    const attempts: Record<string, () => Promise<unknown>> = {
      getRecipe: () => getRecipe(neighbours, id),
      saveRecipe: () => saveRecipe(neighbours, { ...opened, title: "Fremd" }),
      changeIngredient: () => saveIngredient(neighbours, id, { ...egg, status: "ignored" }),
      addIngredient: () => saveIngredient(neighbours, id, { ...answer, originalLine: "Gift" }),
      removeIngredient: () => removeIngredient(neighbours, id, egg),
      archiveRecipe: () => archiveRecipe(neighbours, id),
      restoreRecipe: () => restoreRecipe(neighbours, id),
    };
    for (const [name, attempt] of Object.entries(attempts)) await expect(attempt(), name).rejects.toThrow(NotFoundError);
    expect(await listRecipes(neighbours)).toEqual([]);
    expect(await getRecipe(home, id)).toEqual(opened);
  });

  test("a line cannot be reached through one's own recipe", async () => {
    const [id, own] = [await create([line("1 Ei")]), await create([], {}, neighbours)];
    const egg = await only(id);
    await expect(saveIngredient(neighbours, own, { ...egg, status: "ignored" })).rejects.toThrow(NotFoundError);
    await expect(removeIngredient(neighbours, own, egg)).rejects.toThrow(NotFoundError);
  });

  test("its own foods cannot be used, and its names stay its own", async () => {
    const bar = await createFood(neighbours, { name: "Riegel", section: "snacks", per100g: { kcal: 380, protein: 33, fat: 12, carbs: 35 } });
    const id = await create([line("1 Riegel")]);
    await expect(saveIngredient(home, id, { ...(await only(id)), ...answer, foodId: bar })).rejects.toThrow(NotFoundError);
    expect(await only(id)).toMatchObject({ foodId: null, version: 1 });
    expect(await db.select().from(foodName)).toEqual([]);
  });
});
