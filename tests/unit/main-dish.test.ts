import { expect, test } from "vitest";
import { mainDishOf } from "@/app/(app)/plan/main-dish";
import type { Meal } from "@/app/(app)/plan/week-data";
import type { MealStatus, Slot } from "@/domain/meal";

const meal = (title: string, slot: Slot, type: Meal["type"] = "recipe", status: MealStatus = "planned") =>
  ({ title, slot, type, status, ...((type === "recipe" || type === "leftover") && { recipeId: title }) }) as Meal;
const titleOf = (...meals: Meal[]) => mainDishOf(meals)?.title;

test("dinner stands for the day, then lunch, breakfast and a snack", () => {
  const [oats, lunch, fruit, dinner] = [meal("Müesli", "fruehstueck"), meal("Salat", "mittagessen"), meal("Apfel", "snack"), meal("Rösti", "abendessen")];
  expect(titleOf(oats, lunch, fruit, dinner)).toBe("Rösti");
  expect(titleOf(oats, lunch, fruit)).toBe("Salat");
  expect(titleOf(oats, fruit)).toBe("Müesli");
  expect(titleOf(fruit)).toBe("Apfel");
});

test("of two meals at the same time it is the first with a recipe", () => {
  expect(titleOf(meal("Mia isst bei Lena", "abendessen", "note"), meal("Rösti", "abendessen"), meal("Suppe", "abendessen"))).toBe("Rösti");
  expect(titleOf(meal("Brot", "abendessen", "food"), meal("Rest der Suppe", "abendessen", "leftover"))).toBe("Rest der Suppe");
  expect(titleOf(meal("Fondue", "abendessen", "note"), meal("Brot", "abendessen", "food"))).toBe("Fondue");
  // A recipe at another time does not matter.
  expect(titleOf(meal("Salat", "mittagessen"), meal("Fondue", "abendessen", "note"))).toBe("Fondue");
});

test("what was skipped only stands for the day if there is nothing else", () => {
  const skipped = meal("Rösti", "abendessen", "recipe", "skipped");
  expect(titleOf(meal("Apfel", "snack", "food"), skipped)).toBe("Apfel");
  expect(titleOf(skipped)).toBe("Rösti");
  expect(titleOf(meal("Salat", "mittagessen", "recipe", "skipped"), skipped)).toBe("Rösti");
});

test("an empty day has none", () => {
  expect(mainDishOf([])).toBeUndefined();
});
