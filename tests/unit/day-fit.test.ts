import { describe, expect, test } from "vitest";
import { type DayOf, fitsDay, isLastBigMeal, isNear, tableOf } from "@/domain/day-fit";
import type { Macros, Total } from "@/domain/nutrition";

const NO_GOALS = { kcal: null, protein: null, fat: null, carbs: null };
const macros = (kcal: number, given: Partial<Macros> = {}): Macros => ({ kcal, protein: 0, fat: 0, carbs: 0, ...given });
const total = (kcal: number, missing = 0, given: Partial<Macros> = {}): Total => ({ macros: macros(kcal, given), missing });

describe("coming close to goals", () => {
  test.each([
    [1800, true],
    [1799, false],
    [2200, true],
    [2201, false],
  ])("%d kcal of 2000: %s", (kcal, expected) => {
    expect(isNear(macros(kcal), { ...NO_GOALS, kcal: 2000 })).toBe(expected);
  });

  test("the other goals may be missed by a fifth, and every one of them counts", () => {
    const goals = { kcal: 2000, protein: 100, fat: null, carbs: 0 };
    expect(isNear(macros(2000, { protein: 80, fat: 500, carbs: 500 }), goals)).toBe(true);
    expect(isNear(macros(2000, { protein: 120 }), goals)).toBe(true);
    expect(isNear(macros(2000, { protein: 79 }), goals)).toBe(false);
    expect(isNear(macros(2000, { protein: 121 }), goals)).toBe(false);
  });
});

test("a meal ends the day if every big meal after it is planned", () => {
  expect(isLastBigMeal("abendessen", [])).toBe(true);
  expect(isLastBigMeal("snack", [])).toBe(false);
  expect(isLastBigMeal("mittagessen", ["abendessen"])).toBe(true);
  expect(isLastBigMeal("fruehstueck", ["abendessen"])).toBe(false);
  expect(isLastBigMeal("fruehstueck", ["mittagessen", "abendessen"])).toBe(true);
});

describe("a recipe for the day", () => {
  /** 1500 kcal are planned already for a goal of 2000. */
  const day = (personId: string, given: Partial<DayOf> = {}): DayOf => ({
    personId, goals: { ...NO_GOALS, kcal: 2000 }, planned: total(1500), uncounted: 0, isLast: true, ...given,
  });
  const fits = (people: DayOf[], recipe: Total, table = { servingsToCook: people.length, guests: 0 }) =>
    fitsDay({ total: recipe, servings: 4 }, tableOf(people, table));

  test("fits if everybody comes close with their part of it", () => {
    expect(fits([day("a")], total(2000))).toEqual(["a"]);
    expect(fits([day("a")], total(800))).toBeNull();
    expect(fits([day("a"), day("b")], total(2000))).toEqual(["a", "b"]);
    expect(fits([day("a"), day("b", { planned: total(500) })], total(2000))).toBeNull();
  });

  test("whoever needs more gets more of it, and what is left over is not eaten", () => {
    const people = [day("a", { goals: { ...NO_GOALS, kcal: 1500 }, planned: total(1125) }), day("b", { goals: { ...NO_GOALS, kcal: 2500 }, planned: total(1875) })];
    expect(fits(people, total(2000))).toEqual(["a", "b"]);
    expect(fits([day("a")], total(2000), { servingsToCook: 4, guests: 0 })).toEqual(["a"]);
    expect(fits([day("a")], total(2000), { servingsToCook: 4, guests: 3 })).toEqual(["a"]);
  });

  test("whose goals are hidden or missing is not judged, and nobody else says anything about them", () => {
    const hidden = day("b", { goals: null, planned: null });
    expect(fits([day("a"), hidden], total(2000))).toEqual(["a"]);
    expect(fits([day("a"), day("b", { goals: NO_GOALS })], total(2000))).toEqual(["a"]);
    expect(fits([hidden], total(2000))).toBeNull();
    expect(fits([], total(2000), { servingsToCook: 2, guests: 0 })).toBeNull();
  });

  test("says nothing about a day that is not known in full", () => {
    expect(fits([day("a")], total(2000, 1))).toBeNull();
    expect(fits([day("a", { planned: total(1500, 1) })], total(2000))).toBeNull();
    expect(fits([day("a", { uncounted: 1 })], total(2000))).toBeNull();
    expect(fits([day("a", { isLast: false })], total(2000))).toBeNull();
  });
});
