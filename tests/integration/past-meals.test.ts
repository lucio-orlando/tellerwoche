import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { createFood, savePortion } from "@/server/foods";
import { settlePastMeals } from "@/server/meal-settling";
import {
  archiveRecipe, fillUntouchedLines, findUntouchedLines, getRecipe, removeIngredient, restoreRecipe, saveIngredient, saveRecipe,
} from "@/server/recipes";
import { setTracking } from "@/server/stock";
import { startDatabase } from "./auth-helpers";
import { grams, line, newDish, plan } from "./plan-helpers";
import { clock, ledgerOf, newKitchen, storedMeal } from "./stock-helpers";

// Somebody changes a recipe, and nobody has opened the week since the dish was eaten.

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock("2026-12-28", "12:00");
  await db.delete(household);
  kitchen = await newKitchen();
  return () => void vi.useRealTimers();
});

/** 200 g of rice and one piece of onion, 100 g each, and a line that nobody has read. */
async function eaten() {
  const { home, anna, rice } = kitchen;
  const onion = await createFood(home, { name: "Zwiebel", section: "vorrat", per100g: { kcal: 40, protein: 1, fat: 0, carbs: 8 } });
  await savePortion(home, onion, "stueck", 100);
  const piece = line("1 Zwiebel", { quantity: { min: 1, max: 1 }, unit: "stueck", foodId: onion });
  const recipeId = await newDish(home, [grams(200, rice), piece, line("etwas Reis", { status: "unresolved" })]);
  const id = await plan(home, { date: "2026-12-28", recipeId, eaters: [anna], servingsToCook: 2 });
  return { id, recipeId, onion };
}
type Eaten = Awaited<ReturnType<typeof eaten>>;

const changes: Record<string, (meal: Eaten) => Promise<unknown>> = {
  "the servings": async ({ recipeId }) => saveRecipe(kitchen.home, { ...(await getRecipe(kitchen.home, recipeId)), servings: 4 }),
  "an amount": async ({ recipeId }) => {
    const [first] = (await getRecipe(kitchen.home, recipeId)).ingredients;
    await saveIngredient(kitchen.home, recipeId, { ...first!, quantity: { min: 500, max: 500 } });
  },
  "a new line": ({ recipeId }) =>
    saveIngredient(kitchen.home, recipeId, { originalLine: "90 g Reis", quantity: { min: 90, max: 90 }, unit: "g", foodId: kitchen.rice, status: "ok" }),
  "a line less": async ({ recipeId }) => {
    const [first] = (await getRecipe(kitchen.home, recipeId)).ingredients;
    await removeIngredient(kitchen.home, recipeId, first!);
  },
  "a line that is read later": async ({ recipeId }) => {
    const open = await findUntouchedLines(kitchen.home, recipeId);
    await fillUntouchedLines(kitchen.home, recipeId, new Map([...open.keys()].map((id) => [id, grams(70, kitchen.rice)])));
  },
  "a weight": ({ onion }) => savePortion(kitchen.home, onion, "stueck", 150),
  "a weight in the answer to a line": async ({ recipeId }) => {
    const [, second] = (await getRecipe(kitchen.home, recipeId)).ingredients;
    await saveIngredient(kitchen.home, recipeId, { ...second!, grams: 150 });
  },
  "the way of tracking": () => setTracking(kitchen.home, kitchen.rice, "simple"),
};

const used = async (id: string) =>
  (await ledgerOf(kitchen.home)).filter(({ mealId }) => mealId === id).map(({ foodId, grams: amount }) => [foodId, amount]);

describe("a change of the recipe or its foods", () => {
  test.each(Object.keys(changes))("leaves a dinner two days ago as it was: %s", async (name) => {
    const meal = await eaten();
    clock("2026-12-30", "12:00");
    await changes[name]!(meal);
    const stored = await storedMeal(meal.id);
    expect(stored).toMatchObject({ status: "cooked", snapshot: { [kitchen.anna]: { missing: 1 } } });
    // 700 kcal of rice and 40 of onion, of which one person of two eats half.
    expect(stored!.snapshot![kitchen.anna]!.macros.kcal).toBeCloseTo(370);
    expect(new Map(await used(meal.id) as [string, number][])).toEqual(new Map([[kitchen.rice, -200], [meal.onion, -100]]));
  });

  test("still counts for tonight's dinner after it is over, as that is when people correct a recipe", async () => {
    const meal = await eaten();
    clock("2026-12-28", "21:30");
    await changes["an amount"]!(meal);
    expect(await storedMeal(meal.id)).toMatchObject({ status: "planned" });
    clock("2026-12-29", "08:00");
    await changes["a weight"]!(meal);
    expect(new Map(await used(meal.id) as [string, number][])).toEqual(new Map([[kitchen.rice, -500], [meal.onion, -100]]));
  });

  test("that takes a recipe out of the list or back does not touch its meals", async () => {
    const meal = await eaten();
    clock("2026-12-30", "12:00");
    await archiveRecipe(kitchen.home, meal.recipeId);
    await restoreRecipe(kitchen.home, meal.recipeId);
    await settlePastMeals(kitchen.home);
    expect((await storedMeal(meal.id))!.snapshot![kitchen.anna]!.macros.kcal).toBeCloseTo(370);
  });
});
