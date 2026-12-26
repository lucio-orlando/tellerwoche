import { expect, test } from "vitest";
import { addTotals, type Line, scale, sumLines } from "@/domain/nutrition";

const POULET = { kcal: 110, protein: 23, fat: 2, carbs: 0 };
const NOTHING = { kcal: 0, protein: 0, fat: 0, carbs: 0 };

test("lines add up, and those without a food or a weight are counted as missing", () => {
  const lines: Line[] = [
    { status: "ok", grams: 200, per100g: POULET },
    { status: "to_taste", grams: null, per100g: null },
    { status: "ok", grams: null, per100g: null },
  ];
  expect(sumLines(lines)).toEqual({ macros: { kcal: 220, protein: 46, fat: 4, carbs: 0 }, missing: 1 });
});

test("half of what is needed is still missing", () => {
  expect(sumLines([{ status: "ok", grams: null, per100g: POULET }])).toEqual({ macros: NOTHING, missing: 1 });
  expect(sumLines([{ status: "ok", grams: 100, per100g: null }])).toEqual({ macros: NOTHING, missing: 1 });
});

test("lines to taste and ignored lines count as nothing, even with a food and a weight", () => {
  expect(
    sumLines([
      { status: "to_taste", grams: 5, per100g: POULET },
      { status: "ignored", grams: 100, per100g: POULET },
      { status: "ignored", grams: null, per100g: null },
    ]),
  ).toEqual({ macros: NOTHING, missing: 0 });
});

test("an impossible weight is missing and does not spoil the others", () => {
  const lines = [-5, Number.NaN, Infinity, 100].map((grams): Line => ({ status: "ok", grams, per100g: POULET }));
  expect(sumLines(lines)).toEqual({ macros: POULET, missing: 3 });
});

test.each([500, null, -5, Number.NaN, Infinity])("a food without any values adds nothing and is complete, with %s grams", (grams) => {
  expect(sumLines([{ status: "ok", grams, per100g: NOTHING }])).toEqual({ macros: NOTHING, missing: 0 });
});

test("a food with a single value is still missing without a weight", () => {
  for (const value of ["kcal", "protein", "fat", "carbs"]) {
    expect(sumLines([{ status: "ok", grams: null, per100g: { ...NOTHING, [value]: 0.1 } }]).missing, value).toBe(1);
  }
});

test("scaling changes the amounts and never what is missing", () => {
  const total = { macros: { kcal: 1485, protein: 120, fat: 50, carbs: 130 }, missing: 2 };
  expect(scale(total, 0.4)).toEqual({ macros: { kcal: 594, protein: 48, fat: 20, carbs: 52 }, missing: 2 });
  expect(scale(total, 0).missing).toBe(2);
});

test("totals add up with everything that is missing", () => {
  const macros = { kcal: 100, protein: 10, fat: 5, carbs: 3 };
  expect(addTotals([{ macros, missing: 1 }, { macros, missing: 0 }, { macros, missing: 2 }])).toEqual({
    macros: { kcal: 300, protein: 30, fat: 15, carbs: 9 },
    missing: 3,
  });
  expect(addTotals([])).toEqual({ macros: NOTHING, missing: 0 });
});
