import { expect, test } from "vitest";
import { wholeNumber } from "@/forms/form-state";

test.each([
  ["", null],
  ["  ", null],
  ["0", 0],
  ["2600", 2600],
  ["2’600", 2600],
  ["2'600 ", 2600],
])("%j is read as %s", (typed, number) => {
  expect(wholeNumber(typed)).toBe(number);
});

test.each(["-1", "+1", "1.5", "2.600", "2,600", "1e3", "0x10", "viel", "٣"])("%j is not a whole number", (typed) => {
  expect(wholeNumber(typed)).toBeNaN();
});
