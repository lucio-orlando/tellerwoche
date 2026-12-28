import { expect, test } from "vitest";
import { readAmount } from "@/domain/ingredient-line";
import { amountText, writeAmount } from "@/i18n/amount";
import { type Locale, LOCALES } from "@/i18n/locale";
import { messages } from "@/messages";

const i18n = { locale: "de-CH", t: messages["de-CH"] } as const;
const one = (amount: number) => ({ min: amount, max: amount });

test.each([
  [one(400), "g", "400 g"],
  [one(0.5), "bund", "½ Bund"],
  [one(1.5), "dl", "1½ dl"],
  [one(1 / 3), "l", "⅓ l"],
  [one(12.5), "g", "12.5 g"],
  [{ min: 2, max: 3 }, null, "2–3 Stück"],
  [one(2), "zehe", "2 Zehen"],
  [one(1), "zehe", "1 Zehe"],
  [one(1200), "g", "1’200 g"],
] as const)("%j %s is written %j", (quantity, unit, text) => expect(amountText(quantity, unit, i18n)).toBe(text));

test("what a field shows is read back as the same amount in every language", () => {
  for (const locale of LOCALES) {
    for (const quantity of [one(1 / 3), one(2.25), { min: 1.5, max: 2 }, one(12.5), one(1200), one(99_999), one(0.7), one(7 / 8)]) {
      const { min, max } = readAmount(writeAmount(quantity, locale))!;
      expect([min, max]).toEqual([expect.closeTo(quantity.min, 10), expect.closeTo(quantity.max, 10)]);
    }
  }
});

test("one and a half is one in French, and more than one elsewhere", () => {
  const cloves = (locale: Locale) => amountText({ min: 1.5, max: 1.5 }, "zehe", { locale, t: messages[locale] });
  expect(LOCALES.map(cloves)).toEqual(["1½ Zehen", "1½ cloves", "1½ dientes", "1½ gousse", "1½ spicchi"]);
});
