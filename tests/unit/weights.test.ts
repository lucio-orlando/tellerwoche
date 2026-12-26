import { expect, test } from "vitest";
import { readWeights } from "@/app/(cooking)/weights";

test("what is on the scale is the dish, or the dish with its pot", () => {
  expect(readWeights({ total: "2350", pot: "" })).toEqual({ grams: 2350 });
  expect(readWeights({ total: "2350", pot: "820" })).toEqual({ grams: 1530 });
  expect(readWeights({ total: "2350", pot: "0" })).toEqual({ grams: 2350 });
  // As a scale for kilograms shows it.
  expect(readWeights({ total: " 2.350 ", pot: "0" })).toEqual({ grams: 2350 });
  expect(readWeights({ total: "2.35 kg", pot: "820 g" })).toEqual({ grams: 1530 });
});

test("without the dish there is nothing to divide yet", () => {
  expect(readWeights({ total: "", pot: "" })).toEqual({ grams: null });
  expect(readWeights({ total: "", pot: "820" })).toEqual({ grams: null });
});

test("a weight that cannot be is wrong in its own field", () => {
  for (const total of ["0", "2.35", "-5", "viel", "100001"]) {
    expect(readWeights({ total, pot: "" })).toEqual({ grams: null, wrong: { field: "total", problem: "invalidWeight" } });
  }
  expect(readWeights({ total: "2350", pot: "1,5" })).toEqual({ grams: null, wrong: { field: "pot", problem: "invalidWeight" } });
  for (const pot of ["2350", "3000"]) {
    expect(readWeights({ total: "2350", pot })).toEqual({ grams: null, wrong: { field: "pot", problem: "potTooHeavy" } });
  }
});
