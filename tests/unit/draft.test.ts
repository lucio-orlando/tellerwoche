import { expect, test } from "vitest";
import { type FoodPlan, inputOf, isSamePlan, planNote, planRecipe, presentPlan, readGrams } from "@/app/(app)/plan/draft";
import { cook, invite, newTable, toggleEater } from "@/app/(app)/plan/table";

const recipe = { id: "dal", title: "Dal", servings: 4, kcalPerServing: 500, missing: 0, uncertain: 0 };
const isHere = (id: string) => id !== "mia";

test.each([
  ["150", 150],
  [" 7,5 ", 7.5],
  ["10000", 10_000],
])("%j are grams that can be saved", (typed, grams) => {
  expect(readGrams(typed)).toBe(grams);
});

test.each(["", "0", "1e3", "10001", "-5", "viel"])("%j is refused before it is saved, like afterwards", (typed) => {
  expect(readGrams(typed)).toBeNull();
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
      source: { mealId: "dish", title: "Dal", date: "2026-12-28", kcalPerServing: 500, servingsToCook: 4, missing: 0, uncertain: 0 },
      split: { shares: { anna: 2500, mia: 2500 }, guestShare: 0, leftoverShare: 5000 },
      reserved: 5000,
    },
    isHere,
  );
  expect(inputOf(rest, { date: "2026-12-29", slot: "abendessen" }, null)).toMatchObject({ shares: { anna: 2500 } });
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
