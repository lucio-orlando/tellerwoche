import { describe, expect, test } from "vitest";
import { CATEGORIES, type Category, isStrength, type MeasuredLine, measuresOf, ranked } from "@/domain/strengths";

const LENTILS: MeasuredLine = {
  status: "ok", grams: 200, per100g: { kcal: 300, protein: 24, fat: 2, carbs: 45 }, extras: { fibre: 12, saturatedFat: 0.5 }, isProduce: false,
};
const SPINACH: MeasuredLine = {
  status: "ok", grams: 400, per100g: { kcal: 25, protein: 3, fat: 0.5, carbs: 1 }, extras: { fibre: 2, saturatedFat: 0.1 }, isProduce: true,
};
const SALT: MeasuredLine = {
  status: "ok", grams: null, per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, extras: { fibre: null, saturatedFat: null }, isProduce: false,
};
/** One food with these values in 100 g, for one person. */
const only = (values: Partial<{ kcal: number; protein: number; fibre: number | null; saturatedFat: number | null; grams: number }>) => {
  const { kcal = 100, protein = 0, fibre = 0, saturatedFat = 0, grams = 100 } = values;
  return measuresOf([{ status: "ok", grams, per100g: { kcal, protein, fat: saturatedFat ?? 0, carbs: 0 }, extras: { fibre, saturatedFat }, isProduce: true }], 1);
};
const strong = (measures: ReturnType<typeof measuresOf>) => CATEGORIES.filter((category) => isStrength(category, measures[category]));

describe("measuresOf", () => {
  test("adds up all ingredients, for one serving", () => {
    // 700 kcal, 60 g of protein, 32 g of fibre, 1.4 g of saturated fat and 400 g of spinach for two.
    expect(measuresOf([LENTILS, SPINACH, SALT], 2)).toEqual({
      protein: { value: 34, grams: 30 },
      fibre: { value: 4.6, grams: 16 },
      produce: { value: 200, grams: 200 },
      saturatedFat: { value: 2, grams: 0.7 },
      kcal: { value: 350, grams: null },
    });
  });

  test("does not depend on how large the servings are, except where it says so", () => {
    const [small, large] = [measuresOf([LENTILS, SPINACH], 4), measuresOf([LENTILS, SPINACH], 2)];
    for (const category of ["protein", "fibre", "saturatedFat"] as const) {
      expect(small[category]).toMatchObject({ value: (large[category] as { value: number }).value });
    }
    expect(small.produce).toMatchObject({ value: 100 });
  });

  test("counts nothing that is left out or only to taste", () => {
    const [ignored, taste] = (["ignored", "to_taste"] as const).map((status) => ({ ...LENTILS, status, grams: null, per100g: null, extras: null }));
    expect(measuresOf([SPINACH, ignored!, taste!], 2)).toEqual(measuresOf([SPINACH], 2));
  });

  test("gives no value where one is missing, and only there", () => {
    const own = { ...LENTILS, extras: { fibre: null, saturatedFat: 0.5 } };
    const measures = measuresOf([own, SPINACH], 2);
    expect(measures.fibre).toEqual({ gap: "values", lines: 1 });
    expect(measures.saturatedFat).toMatchObject({ value: 2 });
    // Without a weight, or without a food, nobody knows anything of it.
    const [unweighed, unknown] = [{ ...LENTILS, grams: null }, { ...LENTILS, grams: null, per100g: null, extras: null }];
    for (const category of ["protein", "fibre", "saturatedFat", "kcal"] as const) {
      expect(measuresOf([unweighed, unknown, SPINACH], 2)[category], category).toEqual({ gap: "values", lines: 2 });
    }
    // Lentils without a weight are still no vegetables, but nobody knows what the other line is.
    expect(measuresOf([unweighed, SPINACH], 2).produce).toMatchObject({ value: 200 });
    expect(measuresOf([unknown, SPINACH], 2).produce).toEqual({ gap: "values", lines: 1 });
    expect(measuresOf([{ ...SPINACH, grams: null }], 2).produce).toEqual({ gap: "values", lines: 1 });
  });

  test("knows that without any fat, none of it is saturated", () => {
    const own = { ...SPINACH, per100g: { kcal: 40, protein: 10, fat: 0, carbs: 0 }, extras: { fibre: null, saturatedFat: null } };
    expect(measuresOf([own], 1).saturatedFat).toEqual({ value: 0, grams: 0 });
    expect(measuresOf([own], 1).fibre).toEqual({ gap: "values", lines: 1 });
  });

  test("counts the fibre of a food that has nothing else", () => {
    const husks = { ...SALT, grams: 10, extras: { fibre: 80, saturatedFat: null } };
    expect(measuresOf([SPINACH, husks], 1).fibre).toMatchObject({ grams: 16 });
    expect(measuresOf([SPINACH, { ...husks, grams: null }], 1).fibre).toEqual({ gap: "values", lines: 1 });
  });

  test("does not guess whether an own food is a vegetable", () => {
    const own = { ...LENTILS, isProduce: null };
    expect(measuresOf([own, SPINACH], 2).produce).toEqual({ gap: "values", lines: 1 });
    expect(measuresOf([own, SPINACH], 2).protein).toMatchObject({ grams: 30 });
    // Whatever it is, water and salt are none.
    expect(measuresOf([{ ...SALT, isProduce: null }, SPINACH], 2).produce).toMatchObject({ value: 200 });
  });

  test("says what else is missing", () => {
    expect(measuresOf([LENTILS], null).protein).toEqual({ gap: "servings" });
    expect(measuresOf([], 4).kcal).toEqual({ gap: "ingredients" });
    expect(measuresOf([{ ...LENTILS, status: "ignored" }], 4).kcal).toEqual({ gap: "ingredients" });
    // Tea has no energy that anything could be a share of.
    expect(measuresOf([SALT], 1).protein).toEqual({ gap: "energy" });
    expect(measuresOf([SALT], 1).fibre).toEqual({ gap: "energy" });
    expect(measuresOf([SALT], 1).kcal).toEqual({ gap: "energy" });
  });
});

describe("isStrength", () => {
  test("goes by the value as it is shown, up to the limit and including it", () => {
    // 20 % of 100 kcal are 5 g of protein, and 19.5 % are shown as 20 %.
    expect(strong(only({ protein: 4.88, saturatedFat: 5 }))).toEqual(["protein"]);
    expect(strong(only({ protein: 4.87, saturatedFat: 5 }))).toEqual([]);
    expect(strong(only({ fibre: 2.95, saturatedFat: 5 }))).toEqual(["fibre"]);
    expect(strong(only({ fibre: 2.94, saturatedFat: 5 }))).toEqual([]);
    // 10 % are 1.11 g of saturated fat.
    expect(strong(only({ saturatedFat: 1.16 }))).toEqual(["saturatedFat"]);
    expect(strong(only({ saturatedFat: 1.17 }))).toEqual([]);
    expect(strong(only({ grams: 239.5, saturatedFat: 5 }))).toEqual(["produce"]);
    expect(strong(only({ grams: 239.4, saturatedFat: 5 }))).toEqual([]);
  });

  test("little energy is none, and neither is what nobody knows", () => {
    expect(isStrength("kcal", { value: 1, grams: null })).toBe(false);
    expect(isStrength("protein", { gap: "servings" })).toBe(false);
  });
});

test("a share is never more than all of it", () => {
  // Egg white has more protein than its energy tells.
  expect(only({ kcal: 40, protein: 11 }).protein).toMatchObject({ value: 100 });
});

describe("ranked", () => {
  const dish = (id: string, measures: Partial<Record<Category, number>>) => ({
    id,
    measures: Object.fromEntries(
      CATEGORIES.map((category) => [category, measures[category] === undefined ? { gap: "servings" } : { value: measures[category], grams: null }]),
    ) as ReturnType<typeof measuresOf>,
  });
  const places = (category: Category, ...dishes: ReturnType<typeof dish>[]) =>
    ranked(dishes, category).map(({ item, place }) => `${place} ${item.id}`);

  test("has the most first, but the least of energy and saturated fat", () => {
    const [a, b] = [dish("a", { protein: 10, fibre: 1, produce: 5, saturatedFat: 3, kcal: 500 }), dish("b", { protein: 30, fibre: 4, produce: 9, saturatedFat: 9, kcal: 600 })];
    for (const category of ["protein", "fibre", "produce"] as const) expect(places(category, a, b), category).toEqual(["1 b", "2 a"]);
    for (const category of ["saturatedFat", "kcal"] as const) expect(places(category, b, a), category).toEqual(["1 a", "2 b"]);
  });

  test("shares a place among equals, in the order in which they came", () => {
    const dishes = [dish("a", { protein: 20 }), dish("b", { protein: 30 }), dish("c", { protein: 20 }), dish("d", { protein: 10 })];
    expect(places("protein", ...dishes)).toEqual(["1 b", "2 a", "2 c", "4 d"]);
  });

  test("leaves out what has no value", () => {
    expect(places("protein", dish("a", {}), dish("b", { protein: 0 }))).toEqual(["1 b"]);
  });
});
