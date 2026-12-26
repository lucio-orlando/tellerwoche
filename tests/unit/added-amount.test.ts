import { expect, test } from "vitest";
import { addedAmount } from "@/app/(app)/rezepte/added-amount";
import type { Unit } from "@/domain/units";
import { messages } from "@/messages";

const i18n = { locale: "de-CH", t: messages["de-CH"] } as const;
const one = (amount: number) => ({ min: amount, max: amount });

test.each([
  ["800 g Kartoffeln", 800, "g", 800, null],
  ["0.8 kg Kartoffeln", 800, "g", 800, null],
  ["1 Dose Pelati (400 g)", 1, "dose", 400, null],
  ["2 dl Rahm", 2, "dl", 200, "200 g"],
  ["3 EL Rapsöl", 3, "el", 40.5, "41 g"],
  ["2 Zwiebeln, fein gehackt", 2, null, 200, "200 g"],
  ["1 Prise Safran", 1, "prise", 0.5, "0.5 g"],
  // A person has corrected these, so the recipe says something else than what counts.
  ["300 g Lauch", 250, "g", 250, "250 g"],
  ["2 dl Rahm", 3, "dl", 300, "3 dl · 300 g"],
  // Without an amount.
  ["Salz", null, null, null, null],
] as const)("beside «%s», of which %s %s count, stands %s", (originalLine, amount, unit, grams, expected) => {
  expect(addedAmount({ originalLine, quantity: amount === null ? null : one(amount), unit: unit as Unit | null, grams }, i18n)).toBe(expected);
});

test("a range in grams needs no weight of its middle", () => {
  expect(addedAmount({ originalLine: "200–300 g Lauch", quantity: { min: 200, max: 300 }, unit: "g", grams: 250 }, i18n)).toBeNull();
});
