import { expect, test } from "vitest";
import { z } from "zod";
import { answer, wholeNumber } from "@/forms/form-state";
import { formatNumber } from "@/i18n/format";
import { LOCALES } from "@/i18n/locale";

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
