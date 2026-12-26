import { expect, test } from "vitest";
import { type Quantity, toGrams } from "@/domain/units";

const exactly = (amount: number): Quantity => ({ min: amount, max: amount });
const OIL = [{ unit: "ml" as const, grams: 0.92 }];

test("weights need nothing but the amount", () => {
  expect(toGrams(exactly(250), "g", [])).toBe(250);
  expect(toGrams(exactly(1.5), "kg", [])).toBe(1500);
});

test("a range counts with its middle", () => {
  expect(toGrams({ min: 2, max: 3 }, "stueck", [{ unit: "stueck", grams: 100 }])).toBe(250);
});

test("volumes go through the weight of a millilitre", () => {
  const milk = [{ unit: "ml" as const, grams: 1.03 }];
  expect(toGrams(exactly(100), "ml", milk)).toBeCloseTo(103);
  expect(toGrams(exactly(2), "dl", milk)).toBeCloseTo(206);
  expect(toGrams(exactly(1), "l", milk)).toBeCloseTo(1030);
});

test("spoons hold 15 and 5 ml, unless the food has a weight of its own for them", () => {
  expect(toGrams(exactly(2), "el", OIL)).toBeCloseTo(27.6);
  expect(toGrams(exactly(1), "tl", OIL)).toBeCloseTo(4.6);
  expect(toGrams(exactly(2), "el", [...OIL, { unit: "el", grams: 12 }])).toBe(24);
});

test("a pinch weighs half a gram, unless the food says otherwise", () => {
  expect(toGrams(exactly(2), "prise", [])).toBe(1);
  expect(toGrams(exactly(2), "prise", [{ unit: "prise", grams: 0.3 }])).toBeCloseTo(0.6);
});

test("a bare number counts pieces", () => {
  expect(toGrams(exactly(2), null, [{ unit: "stueck", grams: 55 }])).toBe(110);
});

test("without an amount or a known weight there is no answer", () => {
  expect(toGrams(null, "g", [])).toBeNull();
  expect(toGrams(null, null, [])).toBeNull();
  expect(toGrams(exactly(1), "bund", [])).toBeNull();
  expect(toGrams(exactly(1), "dose", [{ unit: "stueck", grams: 100 }])).toBeNull();
  expect(toGrams(exactly(1), null, [])).toBeNull();
  for (const unit of ["ml", "dl", "l", "el", "tl"] as const) expect(toGrams(exactly(1), unit, [])).toBeNull();
});

test("an impossible amount has no weight", () => {
  for (const amount of [-1, Number.NaN, Infinity]) {
    expect(toGrams(exactly(amount), "g", [])).toBeNull();
    expect(toGrams({ min: 1, max: amount }, "el", OIL)).toBeNull();
  }
});

test("an amount of zero is known", () => {
  expect(toGrams(exactly(0), "g", [])).toBe(0);
});
