import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { correctMeal } from "@/server/correct-meal";
import { createFood, savePortion } from "@/server/foods";
import { leftoversToPlan } from "@/server/meal-choices";
import { settlePastMeals } from "@/server/meal-settling";
import { getWeek, saveMeal } from "@/server/plan";
import {
  archiveRecipe, fillUntouchedLines, findUntouchedLines, getRecipe, removeIngredient, restoreRecipe, saveIngredient, saveRecipe,
} from "@/server/recipes";
import { setTracking } from "@/server/stock";
import { startDatabase } from "./auth-helpers";
import { grams, line, mark, mealOf, newDish, plan } from "./plan-helpers";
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

describe("what is left of a dish that is cooked", () => {
  const [MONDAY, TUESDAY, WEDNESDAY] = ["2026-12-28", "2026-12-29", "2026-12-30"];
  let recipeId: string;
  let dish: string;
  let rest: string;

  /** Four servings with 370 kcal each. Beat takes one of them on Wednesday. */
  beforeEach(async () => {
    const { home, anna, beat } = kitchen;
    ({ recipeId } = await eaten());
    dish = await plan(home, { date: MONDAY, slot: "mittagessen", recipeId, eaters: [anna], servingsToCook: 4 });
    rest = await saveMeal(home, { type: "leftover", date: WEDNESDAY, slot: "mittagessen", sourceMealId: dish, shares: { [beat]: 2500 } });
  });
  /** One serving has 895 kcal from now on. */
  const changeRecipe = async () => changes["an amount"]!({ recipeId } as Eaten);
  const kcalOf = async (date: string, personId: string) => {
    const day = (await getWeek(kitchen.home, date)).days.find((one) => one.date === date)!;
    return day.totals.find((total) => total.personId === personId)!.total.macros.kcal;
  };
  const servedOnWednesday = async () => [
    await kcalOf(WEDNESDAY, kitchen.beat), (await mealOf(kitchen.home, rest, WEDNESDAY, "leftover")).kcalPerServing,
  ];
  const [as, now] = [expect.closeTo(370), expect.closeTo(895)];

  test("has what was in the pot, whoever cooks it differently afterwards", async () => {
    clock(TUESDAY, "12:00");
    await changeRecipe();
    expect(await servedOnWednesday()).toEqual([as, as]);
    // Also once it is eaten, and when it is offered for another meal.
    clock(WEDNESDAY, "12:00");
    expect(await leftoversToPlan(kitchen.home, WEDNESDAY)).toContainEqual(expect.objectContaining({ mealId: dish, kcalPerServing: as, missing: 1 }));
    expect(await mealOf(kitchen.home, dish, MONDAY)).toMatchObject({ kcalPerServing: now, leftoverServing: { kcalPerServing: as, missing: 1 } });
    clock("2026-12-31", "12:00");
    expect(await kcalOf(WEDNESDAY, kitchen.beat)).toEqual(as);
    expect((await storedMeal(rest))!.snapshot).toEqual({ [kitchen.beat]: expect.objectContaining({ missing: 1 }) });
  });

  test("the same if somebody has marked the dish as cooked, and not before", async () => {
    await changeRecipe();
    expect(await servedOnWednesday()).toEqual([now, now]);
    await mark(kitchen.home, dish, "cooked");
    await changes["a line less"]!({ recipeId } as Eaten);
    expect(await servedOnWednesday()).toEqual([now, now]);
    await mark(kitchen.home, dish, "planned");
    expect(await servedOnWednesday()).toEqual([expect.closeTo(20), expect.closeTo(20)]);
  });

  test("follows a correction of the dish, eaten or not, but not a move", async () => {
    const { home, anna, beat } = kitchen;
    const early = await saveMeal(home, { type: "leftover", date: MONDAY, slot: "snack", sourceMealId: dish, shares: { [beat]: 2500 } });
    clock(TUESDAY, "12:00");
    await getWeek(home, TUESDAY);
    await changeRecipe();
    const correct = async (guests: number) => {
      const { version } = (await storedMeal(dish))!;
      await correctMeal(home, {
        type: "recipe", id: dish, version, date: MONDAY, slot: "fruehstueck", recipeId, eaters: [anna], guests, servingsToCook: 4,
      });
    };
    const eatenEarly = async () => (await storedMeal(early))!.snapshot![beat]!.macros.kcal;
    await correct(0);
    expect([await eatenEarly(), ...(await servedOnWednesday())]).toEqual([as, as, as]);
    await correct(1);
    expect([await eatenEarly(), ...(await servedOnWednesday())]).toEqual([now, now, now]);
  });

  test("follows the recipe if the dish was cooked before the app kept what was in it", async () => {
    clock(TUESDAY, "12:00");
    await getWeek(kitchen.home, TUESDAY);
    await db.update(plannedMeal).set({ snapshot: sql`${plannedMeal.snapshot} - 'pot'` }).where(eq(plannedMeal.id, dish));
    await changeRecipe();
    expect(await kcalOf(MONDAY, kitchen.anna)).toEqual(expect.closeTo(2 * 370));
    expect(await servedOnWednesday()).toEqual([now, now]);
  });
});
