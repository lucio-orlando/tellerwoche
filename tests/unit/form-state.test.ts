import { describe, expect, test } from "vitest";
import { z } from "zod";
import { answer, errorCodeOf } from "@/forms/form-state";
import { decimalNumber, readGrams, wholeNumber } from "@/forms/typed-number";
import { formatNumber } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";
import { LeftoverMovedError } from "@/server/dishes";
import { ConflictError } from "@/server/errors";
import { HasLeftoversError, MealSettledError } from "@/server/plan";
import { ListFullError } from "@/server/shopping-ops";
import { MealDeletedError } from "@/server/stock";

test.each([
  ["", null],
  ["  ", null],
  ["0", 0],
  ["2600", 2600],
  ["2’600", 2600],
  ["2'600 ", 2600],
  ["2.600", 2600],
  ["2,600", 2600],
  ["2 600", 2600],
  ["12’345", 12345],
  ["1.234.567", 1234567],
])("%j is read as %s", (typed, number) => {
  expect(wholeNumber(typed)).toBe(number);
});

test.each([
  "-1", "+1", "2.5", "2,5", "2.50", "2,50", "2.6000", "2600.0", "1.234,5", "1.234,567", "1234.567", ".600", "2’60",
  "1e3", "0x10", "viel", "٣",
])("%j is not a whole number", (typed) => {
  expect(wholeNumber(typed)).toBeNaN();
});

test("every language's own way to write a number is read back", () => {
  for (const locale of LOCALES) expect(wholeNumber(formatNumber(98_765, locale))).toBe(98_765);
});

test("a wrong goal is marked at its own field, and only there", async () => {
  const goals = z.object({ kcal: z.int(), protein: z.int(), fat: z.int() });
  const state = await answer(async () => {
    goals.parse({ kcal: Number.NaN, protein: 120, fat: Number.NaN });
    return {};
  }, { kcal: "viel" });
  expect(state).toEqual({ error: "invalidGoals", fields: ["kcal", "fat"], values: { kcal: "viel" } });
});

test.each([
  ["", null],
  ["0", 0],
  ["12", 12],
  ["1,5", 1.5],
  [" 1.25 ", 1.25],
])("%j is read as the number %s", (typed, number) => {
  expect(decimalNumber(typed)).toBe(number);
});

test.each(["-1", "1e3", "viel", "1.2.3", ",5", "5,", "1’000", "<1"])("%j is no number for a field", (typed) => {
  expect(decimalNumber(typed)).toBeNaN();
});

test("wrong nutrition values of a food are marked one by one", async () => {
  const food = z.object({ name: z.string(), per100g: z.object({ kcal: z.number(), fat: z.number() }) });
  const state = await answer(async () => {
    food.parse({ name: "Riegel", per100g: { kcal: Number.NaN, fat: null } });
    return {};
  });
  expect(state).toMatchObject({ error: "invalidNutrients", fields: ["kcal", "fat"] });
});

test("so are fibre and saturated fat", async () => {
  const food = z.object({ extras: z.object({ fibre: z.number() }) });
  const state = await answer(async () => {
    food.parse({ extras: { fibre: Number.NaN } });
    return {};
  });
  expect(state).toMatchObject({ error: "invalidExtras", fields: ["fibre"] });
});

test.each([
  ["servings", "invalidServings"],
  ["steps", "tooManySteps"],
  ["ingredientLines", "tooManyIngredients"],
  ["endDate", "invalidEndDate"],
  ["text", "invalidText"],
])("a wrong %s has its own sentence", async (field, error) => {
  const state = await answer(async () => {
    z.object({ [field]: z.int() }).parse({});
    return {};
  });
  expect(state).toMatchObject({ error, fields: [field] });
});

test("a change that came second says so", async () => {
  expect(await answer(() => Promise.reject(new ConflictError()))).toMatchObject({ error: "conflict" });
});

test.each([
  [new HasLeftoversError(1), "hasLeftovers"],
  [new MealSettledError(), "mealSettled"],
  // There is nothing to save again, as with other conflicts, or nothing to set back any more.
  [new LeftoverMovedError(), "leftoverMoved"],
  [new MealDeletedError(), "mealDeleted"],
  [new ListFullError(), "listFull"],
])("what cannot be changed has a text of its own: %s", (error, code) => {
  expect(errorCodeOf(error)).toBe(code);
});

describe("a weight in a field", () => {
  test("is read with a point, a comma, or groups of thousands", () => {
    expect(["250", " 7,5 ", "7.5", "1’500", "1'500", "1.500", "0"].map(readGrams)).toEqual([250, 7.5, 7.5, 1500, 1500, 1500, 0]);
    expect(["", " ", "viel", "-3", "g"].map(readGrams)).toEqual([null, null, Number.NaN, Number.NaN, Number.NaN]);
  });

  test("that starts with a zero is less than one gram", () => {
    expect(["0.125", "0,125"].map(readGrams)).toEqual([0.125, 0.125]);
  });

  test("can have a unit, and three digits after the point are no thousands in kilos", () => {
    expect(["250 g", "250g", "2 kg", "1.5KG", "0,3 kg", "1.250 kg", "1.1 kg"].map(readGrams)).toEqual([250, 250, 2000, 1500, 300, 1250, 1100]);
    expect(["kg", "2 l", "2 kg kg"].map(readGrams)).toEqual([Number.NaN, Number.NaN, Number.NaN]);
  });
});
