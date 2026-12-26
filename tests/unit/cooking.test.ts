import { describe, expect, test } from "vitest";
import { amountFor, divideWeight, mentionsAmounts, scaleAmount } from "@/domain/cooking";
import type { Unit } from "@/domain/units";
import { seeded } from "./seeded";

const one = (amount: number) => ({ min: amount, max: amount });
const scaled = (amount: number, unit: Unit | null, factor: number) => scaleAmount({ quantity: one(amount), unit, grams: null }, factor).quantity.min;

describe("another number of servings", () => {
  test.each([
    [500, "g", 1.5, 750],
    [125, "g", 1.5, 188],
    [7, "g", 0.75, 5.3],
    [250, "ml", 5 / 6, 208],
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
    expect(scaled(0.1, "kg", 0.01)).toBeCloseTo(0.01, 10);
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
    expect(amountFor({ ...certain, isAsWritten: false }, 1)).toEqual({ amount, times: null });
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

describe("a step with amounts in it", () => {
  test.each([
    "200 g Butter schmelzen.",
    "2 Eier verquirlen und 10 Minuten warten.",
    "½ Zitrone auspressen.",
    "Add 1 cup of stock and simmer for 5 min.",
    "Hornear 20 minutos con 100 ml de leche.",
    "In 4 Portionen teilen.",
  ])("%s", (step) => expect(mentionsAmounts(step)).toBe(true));

  test.each([
    "Den Lauch in Ringe schneiden.",
    "Bei 200 Grad 35 Minuten backen.",
    "Bei 180 °C (Umluft 160°C) 30–35 Min. backen.",
    "In 2 cm dicke Scheiben schneiden, 1½ Stunden ziehen lassen.",
    "Bake at 350 degrees for 1 to 2 hours, stirring 3 times.",
    "Hornear a 180 grados de 20 a 25 minutos.",
    "Auf Stufe 6 aufkochen.",
    "",
  ])("not in: %s", (step) => expect(mentionsAmounts(step)).toBe(false));

  test("takes no longer for a text that wants it to", () => {
    const start = performance.now();
    for (const step of ["1".repeat(2000), "1 ".repeat(1000), "1 bis ".repeat(333)]) mentionsAmounts(step);
    expect(performance.now() - start).toBeLessThan(50);
  });
});
