import { describe, expect, test } from "vitest";
import { packageGrams, plausibleValues, questionAbout } from "@/domain/label";

describe("the size of a package", () => {
  test.each([
    ["500 g", 500],
    ["500g", 500],
    ["1 kg", 1000],
    ["1,5 kg", 1500],
    ["1.5 KG", 1500],
    ["250 ml", 250],
    ["33 cl", 330],
    ["5 dl", 500],
    ["1 L", 1000],
    ["0,750 l", 750],
    ["1'000 g", 1000],
    ["1’000 g", 1000],
    ["500 g ℮", 500],
    ["500 g e", 500],
    ["6 x 125 g", 750],
    ["6x125g", 750],
    ["6 × 1,5 l", 9000],
    ["4*125 g", 500],
    ["125 g x 4", 500],
    ["6\u00a0x\u00a0125\u00a0g", 750],
    ["500 g (4 x 125 g)", 500],
    ["6 x 125 g = 750 g", 750],
    ["33 cl / 330 ml", 330],
    ["500 gr", 500],
    ["500 Gramm", 500],
    ["1 Liter", 1000],
    ["1,5 litres", 1500],
    ["500 g.", 500],
    ["4 x 125 gr. (500 g)", 500],
  ])("%s is %d g", (text, grams) => {
    expect(packageGrams(text)).toBe(grams);
  });

  test.each([
    ["nothing", ""],
    ["no unit", "500"],
    ["no number", "g"],
    ["another unit", "16 oz"],
    ["a longer word", "5 grosse"],
    ["a point that may divide thousands, with a word", "1.000 Gramm"],
    ["pieces", "6 Stück"],
    ["words around it", "ca. 500 g"],
    ["two different sizes", "400 g (240 g)"],
    ["volume and another weight", "1 l (1,03 kg)"],
    ["a point that may divide thousands", "1.000 g"],
    ["a comma that may divide thousands", "1,500 ml"],
    ["a range", "400-500 g"],
    ["below zero", "-500 g"],
    ["zero", "0 g"],
    ["less than a gram", "0,5 g"],
    ["more than anybody carries", "60 kg"],
    ["zero packages", "0 x 125 g"],
    ["packages of packages", "2 x 6 x 125 g"],
  ])("is unknown with %s: %s", (_why, text) => {
    expect(packageGrams(text)).toBeNull();
  });

  test("is unknown at once for endless text", () => {
    const start = performance.now();
    for (const part of ["1", "1 ", "( ", "1 x ", "1 g ("]) expect(packageGrams(part.repeat(200_000))).toBeNull();
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("values of a label", () => {
  const oats = { kcal: 372, protein: 13.5, fat: 7, carbs: 58.7 };

  test("stay as they are if they fit together", () => {
    expect(plausibleValues(oats)).toEqual(oats);
    expect(plausibleValues({ kcal: 900, protein: 0, fat: 100, carbs: 0 })).toMatchObject({ fat: 100 });
    expect(plausibleValues({ kcal: 0, protein: 0, fat: 0, carbs: 0 })).toEqual({ kcal: 0, protein: 0, fat: 0, carbs: 0 });
  });

  test("stay without the ones that nobody entered", () => {
    expect(plausibleValues({ kcal: 372, fat: 7 })).toEqual({ kcal: 372, fat: 7 });
    expect(plausibleValues({})).toEqual({});
  });

  test.each([
    ["below zero", { ...oats, fat: -1 }, { kcal: 372, protein: 13.5, carbs: 58.7 }],
    ["over 100 g", { ...oats, protein: 135 }, { kcal: 372, fat: 7, carbs: 58.7 }],
    ["more energy than pure fat", { ...oats, kcal: 1556 }, { protein: 13.5, fat: 7, carbs: 58.7 }],
    ["no number", { ...oats, kcal: Number.NaN }, { protein: 13.5, fat: 7, carbs: 58.7 }],
  ])("lose one that is %s", (_what, values, rest) => {
    expect(plausibleValues(values)).toEqual(rest);
  });

  test("lose protein, fat and carbohydrates if they weigh more than the food", () => {
    expect(plausibleValues({ kcal: 400, protein: 40, fat: 30, carbs: 30.1 })).toEqual({ kcal: 400 });
    // As floating point numbers, these are a little more than 100.
    expect(plausibleValues({ kcal: 400, protein: 33.3, fat: 0.1, carbs: 66.6 })).toMatchObject({ carbs: 66.6 });
  });

  test("are all lost if the energy does not fit the rest", () => {
    // Kilojoules in the place of kilocalories, and the other way round.
    expect(plausibleValues({ kcal: 272, protein: 3.4, fat: 3.5, carbs: 4.8 })).toEqual({});
    expect(plausibleValues({ kcal: 89, protein: 13.5, fat: 7, carbs: 58.7 })).toEqual({});
  });

  test.each([
    ["erythritol, a sweetener", { kcal: 0, protein: 0, fat: 0, carbs: 100 }],
    ["psyllium husks, almost only fibre", { kcal: 200, protein: 2, fat: 0.5, carbs: 2 }],
    ["a spirit of 40 percent", { kcal: 231, protein: 0, fat: 0, carbs: 0 }],
  ])("are lost although true for %s, so whoever types them is only asked", (_food, values) => {
    expect(plausibleValues(values)).toEqual({});
    expect(questionAbout(values)).toBe("odd_energy");
  });

  test("raise no question if they fit, and another one if nobody seems to have entered them", () => {
    expect(questionAbout(oats)).toBeNull();
    expect(questionAbout({ kcal: 0, protein: 0, fat: 0, carbs: 0 })).toBe("no_values");
    // Kilojoules
    expect(questionAbout({ kcal: 850, protein: 3.4, fat: 3.5, carbs: 4.8 })).toBe("odd_energy");
  });

  test.each([
    ["cucumber", { kcal: 12, protein: 0.6, fat: 0.1, carbs: 2.2 }, 0],
    ["cocoa with much fibre", { kcal: 354, protein: 20, fat: 21, carbs: 11 }, 0],
    ["chewing gum with sweeteners", { kcal: 155, protein: 0, fat: 0, carbs: 64 }, 0],
    ["beer", { kcal: 43, protein: 0.5, fat: 0, carbs: 3.1 }, 5],
    ["wine", { kcal: 83, protein: 0.1, fat: 0, carbs: 2.6 }, 13],
    ["vodka", { kcal: 222, protein: 0, fat: 0, carbs: 0 }, 40],
  ])("fit for %s", (_food, values, alcohol) => {
    expect(plausibleValues(values, alcohol)).toEqual(values);
  });
});
