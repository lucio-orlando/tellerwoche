import { expect, test } from "vitest";
import { isNoticeable, sumGrams } from "@/domain/grams";

test("decimals add up as on paper", () => {
  expect(sumGrams([0.1, 0.2])).toBe(0.3);
  expect(sumGrams([0.3, -0.1, -0.2])).toBe(0);
  expect(sumGrams([500, -500 / 3, -500 / 3, -500 / 3])).toBe(0);
  expect(sumGrams([])).toBe(0);
});

test("keeps thousandths of a gram", () => {
  expect(sumGrams([0.0014])).toBe(0.001);
  expect(sumGrams([1.0006])).toBe(1.001);
});

test("a tiny negative rest is a plain 0", () => {
  expect(Object.is(sumGrams([-0.0001]), 0)).toBe(true);
});

test("the order does not matter, not even for halves of a thousandth", () => {
  const grams = [0.0001, 0.0002, 0.0002, 0.1, 0.7];
  expect(sumGrams([0.7, 0.0002, 0.1, 0.0001, 0.0002])).toBe(sumGrams(grams));
  expect(sumGrams([...grams].reverse())).toBe(sumGrams(grams));
  expect(sumGrams(Object.freeze(grams))).toBe(0.801);
});

test("a difference counts from 1 g on, or from a share of what is small", () => {
  expect([0.99, 1, -1].map((grams) => isNoticeable(grams, 500, 0.1))).toEqual([false, true, true]);
  expect([0.04, 0.05, -0.5].map((grams) => isNoticeable(grams, 0.5, 0.1))).toEqual([false, true, true]);
});
