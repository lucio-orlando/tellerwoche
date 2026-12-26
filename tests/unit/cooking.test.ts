import { describe, expect, test } from "vitest";
import { amountFor, divideWeight, scaleAmount } from "@/domain/cooking";
import type { Unit } from "@/domain/units";
import { seeded } from "./seeded";

const one = (amount: number) => ({ min: amount, max: amount });
const scaled = (amount: number, unit: Unit | null, factor: number) => scaleAmount({ quantity: one(amount), unit, grams: null }, factor).quantity.min;

describe("another number of servings", () => {
  test.each([
    [500, "g", 1.5, 750],
    [270, "g", 0.75, 200],
    [150, "g", 0.75, 115],
    [35, "g", 0.75, 26],
    [7, "g", 0.75, 5.5],
    [250, "ml", 5 / 6, 210],
    [2, "dl", 7 / 6, 2.3],
    [1, "l", 1.1, 1.1],
    [1.5, "kg", 1.25, 1.88],
  ] as const)("%d %s times %d is as exact as a scale or a jug", (amount, unit, factor, expected) => {
    expect(scaled(amount, unit, factor)).toBeCloseTo(expected, 10);
  });

  test.each([
    [2, null, 1.5, 3],
    [1, "stueck", 0.75, 0.75],
    [1, "stueck", 5 / 6, 0.875],
    [2, "el", 7 / 6, 2 + 1 / 3],
    [3, "el", 1.25, 3.75],
    [1, "tl", 1 / 6, 0.125],
    [9, "stueck", 1.3, 12],
  ] as const)("%d %s times %d is a part that somebody can cut or spoon", (amount, unit, factor, expected) => {
    expect(scaled(amount, unit, factor)).toBeCloseTo(expected, 10);
  });

  test("what is there never becomes nothing", () => {
    expect(scaled(1, "prise", 0.01)).toBeCloseTo(1 / 8, 10);
    expect(scaled(0.5, "g", 0.01)).toBeCloseTo(0.1, 10);
  });

  // Yeast and salt.
  test.each([[1.5, 0.5, 0.8], [1, 1.5, 1.5], [0.5, 0.5, 0.3], [2, 1.5, 3]])("of %d g times %d, half a gram would be too much", (amount, factor, expected) => {
    expect(scaled(amount, "g", factor)).toBeCloseTo(expected, 10);
  });

  test("is never more than an eighth beside the exact amount, and more stays more", () => {
    let before = 0;
    for (let grams = 0.5; grams < 1500; grams += 0.1) {
      const rounded = scaled(grams / 1.5, "g", 1.5);
      expect(Math.abs(rounded - grams) / grams).toBeLessThanOrEqual(0.125);
      expect(rounded).toBeGreaterThanOrEqual(before);
      before = rounded;
    }
  });

  test("the weight in brackets is rounded like any other", () => {
    expect(scaleAmount({ quantity: one(2), unit: null, grams: 135 }, 0.75).grams).toBe(100);
    expect(scaleAmount({ quantity: one(1), unit: "dose", grams: 156.25 }, 2).grams).toBe(310);
  });

  test.each([
    [{ quantity: one(0.1), unit: "kg" }, 1 / 4, { quantity: one(25), unit: "g" }],
    [{ quantity: one(0.5), unit: "l" }, 0.75, { quantity: one(380), unit: "ml" }],
    [{ quantity: one(1), unit: "dl" }, 0.25, { quantity: one(25), unit: "ml" }],
    [{ quantity: { min: 1, max: 2 }, unit: "kg" }, 0.75, { quantity: { min: 750, max: 1500 }, unit: "g" }],
    [{ quantity: one(2), unit: "kg" }, 0.5, { quantity: one(1), unit: "kg" }],
  ] as const)("%o times %d is measured in the smaller unit as soon as it is less than one", (amount, factor, expected) => {
    expect(scaleAmount({ ...amount, grams: null }, factor)).toEqual({ ...expected, grams: null });
  });

  test("both ends of a range and the weight grow alike", () => {
    expect(scaleAmount({ quantity: { min: 2, max: 3 }, unit: null, grams: 250 }, 2)).toEqual({ quantity: { min: 4, max: 6 }, unit: null, grams: 500 });
  });
});

describe("the amount beside a line", () => {
  const amount = { quantity: one(500), unit: "g", grams: 500 } as const;
  const certain = { amount, isAsWritten: true, hasAmount: true };

  test("is not repeated where the line says it", () => {
    expect(amountFor(certain, 1)).toEqual({ amount: null, times: null });
  });

  test("is the scaled one for more servings, or the one that a person has corrected", () => {
    expect(amountFor(certain, 1.5)).toEqual({ amount: { quantity: one(750), unit: "g", grams: 750 }, times: null });
    const corrected = { ...amount, quantity: one(503), grams: 503 };
    expect(amountFor({ ...certain, amount: corrected, isAsWritten: false }, 1)).toEqual({ amount: corrected, times: null });
  });

  describe("of a spoon that nobody can fill so little or so exactly", () => {
    const yeast = { amount: { quantity: one(0.25), unit: "tl", grams: null }, isAsWritten: true, hasAmount: true } as const;

    test("is the written one, with how many times that", () => {
      // An eighth would be the double.
      expect(amountFor(yeast, 0.25)).toEqual({ amount: null, times: 0.25 });
      expect(amountFor({ ...yeast, amount: { ...yeast.amount, quantity: { min: 0.25, max: 2 } } }, 0.25)).toEqual({ amount: null, times: 0.25 });
    });

    test("is the corrected one, as the wording says another", () => {
      expect(amountFor({ ...yeast, isAsWritten: false }, 0.25)).toEqual({ amount: yeast.amount, times: 0.25 });
    });

    test("stays rounded where that hardly matters, and for pieces", () => {
      expect(amountFor(yeast, 0.5)).toEqual({ amount: { ...yeast.amount, quantity: one(1 / 8) }, times: null });
      expect(amountFor({ ...yeast, amount: { ...yeast.amount, quantity: one(2) } }, 7 / 6).amount!.quantity.min).toBeCloseTo(2 + 1 / 3, 10);
      expect(amountFor({ ...yeast, amount: { ...yeast.amount, unit: "stueck" } }, 0.25).times).toBeNull();
    });
  });

  test("is left to the person where the app is not sure what the line says", () => {
    expect(amountFor({ amount: null, isAsWritten: false, hasAmount: true }, 1.5)).toEqual({ amount: null, times: 1.5 });
    expect(amountFor({ amount: null, isAsWritten: false, hasAmount: true }, 1)).toEqual({ amount: null, times: null });
    expect(amountFor({ amount: null, isAsWritten: false, hasAmount: false }, 1.5)).toEqual({ amount: null, times: null });
  });
});

describe("dividing a weight", () => {
  test("follows the shares, and lost grams go to the largest fractions", () => {
    expect(divideWeight(1000, [4000, 6000])).toEqual([400, 600]);
    expect(divideWeight(1000, [3334, 3333, 3333])).toEqual([334, 333, 333]);
    expect(divideWeight(100, [3333, 3333, 3334])).toEqual([33, 33, 34]);
    expect(divideWeight(1, [5000, 5000])).toEqual([1, 0]);
    expect(divideWeight(850, [10_000, 0])).toEqual([850, 0]);
  });

  test("always adds up to what is on the scale, and nobody is off by a gram", () => {
    const random = seeded(7);
    for (let round = 0; round < 500; round++) {
      const cuts = Array.from({ length: 1 + Math.floor(random() * 12) }, () => Math.floor(random() * 10_001)).sort((a, b) => a - b);
      const shares = [...cuts, 10_000].map((cut, i) => cut - (cuts[i - 1] ?? 0));
      const grams = 1 + Math.floor(random() * 100_000);
      const parts = divideWeight(grams, shares);
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(grams);
      parts.forEach((part, i) => expect(Math.abs(part - (grams * shares[i]!) / 10_000)).toBeLessThan(1));
    }
  });
});
