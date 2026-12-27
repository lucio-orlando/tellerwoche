import { describe, expect, test } from "vitest";
import {
  factsOf, type FoodPlan, inputOf, isSamePlan, leftoverChoiceOf, type LeftoverPlan, planFood, planNote, planOf, planRecipe, presentPlan, possibleGrams, type RecipePlan, shownFigures,
} from "@/app/(app)/plan/draft";
import { cook, invite, newTable, toggleEater } from "@/app/(app)/plan/table";
import type { Meal, MealOf } from "@/app/(app)/plan/week-data";

const recipe = { id: "dal", title: "Dal", imageId: null, servings: 4, kcalPerServing: 500, missing: 0, uncertain: 0 };
const isHere = (id: string) => id !== "mia";

test.each([
  ["150", 150],
  [" 7,5 ", 7.5],
  ["10000", 10_000],
  ["1.500", 1500],
  ["1'500 g", 1500],
  ["1.5 kg", 1500],
])("%j are grams that can be saved", (typed, grams) => {
  expect(possibleGrams(typed)).toBe(grams);
});

test.each(["", "0", "1e3", "10001", "-5", "viel"])("%j is refused before it is saved, like afterwards", (typed) => {
  expect(possibleGrams(typed)).toBeNull();
});

test("whoever is not there any more leaves the plan", () => {
  const dish = presentPlan(planRecipe(recipe, [], newTable(["anna", "mia"])), isHere);
  expect(dish).toMatchObject({ table: { eaters: ["anna"], cooked: 1 } });
  const note = planNote("Fondue", [{ id: "anna", name: "Anna", isRemoved: false, goals: null }, { id: "mia", name: "Mia", isRemoved: false, goals: null }]);
  expect(presentPlan(note, isHere)).toMatchObject({ eaters: ["anna"] });
  const food: FoodPlan = { type: "food", food: { id: "banane", title: "Banane", kcalPer100g: 90 }, grams: { anna: "100", mia: "80" }, usualGrams: "100" };
  expect(presentPlan(food, isHere)).toMatchObject({ grams: { anna: "100" } });
  const rest = presentPlan(
    {
      type: "leftover",
      source: { mealId: "dish", title: "Dal", imageId: null, date: "2026-12-28", kcalPerServing: 500, servingsToCook: 4, missing: 0, uncertain: 0 },
      split: { shares: { anna: 2500, mia: 2500 }, guestShare: 0, leftoverShare: 5000 },
      reserved: 5000,
    },
    isHere,
  );
  expect(inputOf(rest, { date: "2026-12-29", slot: "abendessen" }, { id: "rest", version: 1 })).toMatchObject({ shares: { anna: 2500 } });
});

test("a plan in which everybody is there stays the same", () => {
  const plan = planRecipe(recipe, [], newTable(["anna", "beat"]));
  expect(presentPlan(plan, isHere)).toBe(plan);
});

test("a plan that is changed and changed back is the same", () => {
  const plan = planRecipe(recipe, [], newTable(["anna", "beat"]));
  const away = { ...plan, table: toggleEater(plan.table, "anna") };
  expect(isSamePlan(plan, away)).toBe(false);
  expect(isSamePlan(plan, { ...away, table: toggleEater(away.table, "anna") })).toBe(true);
  expect(isSamePlan(plan, { ...plan, table: cook(plan.table, 3) })).toBe(false);
  expect(isSamePlan(plan, { ...plan, table: invite(plan.table, 1) })).toBe(false);
  expect(isSamePlan(plan, { ...plan, recipe: { ...recipe, id: "suppe" } })).toBe(false);
});

test("grams in the sheet are compared and shown as they are read", () => {
  const eaten = (typed: string): FoodPlan => ({ type: "food", food: { id: "banane", title: "Banane", kcalPer100g: 90 }, grams: { anna: typed }, usualGrams: "100" });
  expect(isSamePlan(eaten("1500"), eaten("1.5 kg"))).toBe(true);
  expect(isSamePlan(eaten("1.5"), eaten("1.500"))).toBe(false);
  // What is stored with three digits after the point must not come back as thousands.
  const option = { id: "banane", name: "Banane", per100g: { kcal: 90, protein: 1, fat: 0, carbs: 20 } };
  for (const grams of [7.125, 1500, 7.5, 0.25]) {
    expect(possibleGrams(planFood({ ...option, portions: [{ unit: "stueck", grams }] } as Parameters<typeof planFood>[0], "anna").usualGrams)).toBe(grams);
  }
});

const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW] = ["2026-12-29", "2026-12-31"];
const stored: MealOf<"recipe"> = {
  id: "dinner", version: 1, date: TODAY, slot: "abendessen", status: "cooked", type: "recipe", title: "Dal", recipeId: "dal", imageId: null,
  recipeServings: 4, servingsToCook: 3, guests: 0, guestShare: 0, leftoverShare: 3334, leftoverTaken: 0, leftovers: [], sharesByHand: false,
  eaters: [{ personId: "anna", share: 3333, grams: null }, { personId: "beat", share: 3333, grams: null }],
  kcalPerServing: 1176, missing: 0, uncertain: 1, asEaten: { kcal: 588, missing: 2 }, usedStock: true,
  leftoverServing: { kcalPerServing: 590, missing: 2 },
};
const now = (meal: Meal, date: string, plan = planOf(meal)) => factsOf(plan, meal, date, TODAY);

describe("what is certain about a stored meal", () => {
  test("of a cooked one, the amount and the split", () => {
    expect(now(stored, TODAY)).toMatchObject({ staysCooked: true, isPlannedAgain: false, plan: { table: { inPot: 3, isEaten: false, stored: { cooked: 3 } } } });
    expect(now({ ...stored, status: "planned" }, TODAY).plan).toMatchObject({ table: { inPot: undefined, stored: { cooked: 3 } } });
    // The goals can have changed since it was skipped, and it is divided anew.
    expect(now({ ...stored, status: "skipped" }, TODAY).plan).toMatchObject({ table: { inPot: undefined, stored: undefined } });
  });

  test("moved to a later day, a cooked one is only a plan again", () => {
    expect(now(stored, TOMORROW)).toMatchObject({ staysCooked: false, isPlannedAgain: true, plan: { table: { inPot: undefined, stored: undefined } } });
    expect(now({ ...stored, date: "2026-12-20" }, TODAY)).toMatchObject({ isPlannedAgain: true });
    // On a past day everything counts as cooked.
    expect(now({ ...stored, date: "2026-12-20" }, YESTERDAY)).toMatchObject({ staysCooked: true, plan: { table: { inPot: 3, isEaten: true } } });
    expect(now({ ...stored, date: TOMORROW }, TODAY)).toMatchObject({ staysCooked: true, plan: { table: { isEaten: false } } });
  });

  test("moved there and back again, it is as before", () => {
    const { plan } = now(stored, TOMORROW);
    expect(now(stored, TODAY, plan)).toEqual(now(stored, TODAY));
  });

  test("a new meal has nothing of that", () => {
    const plan = planOf(stored);
    expect(factsOf(plan, null, TODAY, TODAY)).toEqual({ plan, staysCooked: false, isPlannedAgain: false });
  });
});

describe("the energy in the sheet", () => {
  test("is what everybody got, until something about it changes", () => {
    const plan = planOf(stored) as RecipePlan;
    expect(shownFigures(plan, stored, { isAsEaten: true })).toEqual({ kcal: 588, missing: 2, uncertain: 1 });
    expect(shownFigures(plan, stored, { isAsEaten: false })).toEqual({ kcal: 1176, missing: 0, uncertain: 1 });
    expect(shownFigures(plan, { ...stored, asEaten: null }, { isAsEaten: true })).toEqual({ kcal: 1176, missing: 0, uncertain: 1 });
    expect(shownFigures(plan, null, { isAsEaten: false })).toMatchObject({ kcal: 1176 });
  });

  test("of what is left over is that of the pot", () => {
    expect(leftoverChoiceOf(stored)).toMatchObject({ mealId: "dinner", kcalPerServing: 590, missing: 2, uncertain: 1, available: 3334 });
  });
});

describe("a leftover that was skipped", () => {
  const source = { mealId: "dinner", date: TODAY, servingsToCook: 4, isPotKnown: true, leftoverShare: 5000, leftoverTaken: 0 };
  const rest = {
    id: "rest", version: 1, date: TOMORROW, slot: "mittagessen", status: "skipped", type: "leftover", title: "Dal", recipeId: "dal", imageId: null, source,
    eaters: [{ personId: "anna", share: 3000, grams: null }], kcalPerServing: 500, missing: 0, uncertain: 0, asEaten: null, usedStock: false,
  } as MealOf<"leftover">;
  const reserved = (meal: Meal) => (planOf(meal) as LeftoverPlan).reserved;

  test("has given its share back, which is not there twice", () => {
    expect(reserved({ ...rest, status: "planned", source: { ...source, leftoverTaken: 3000 } })).toBe(5000);
    expect(reserved(rest)).toBe(5000);
    // Somebody else has it now. It still shows what it was.
    expect(reserved({ ...rest, source: { ...source, leftoverTaken: 4000 } })).toBe(7000);
  });
});
