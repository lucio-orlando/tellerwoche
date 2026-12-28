import { describe, expect, test } from "vitest";
import { addressOf, categoryOf } from "@/app/(app)/rezepte/address";
import { amountText, detailText, gapText, limitText } from "@/app/(app)/rezepte/ranking-texts";
import { CATEGORIES, type Measures } from "@/domain/strengths";
import type { ServerI18n } from "@/server/i18n";
import { messages } from "@/messages";
import { joined } from "./grams";

const de: ServerI18n = { locale: "de-CH", t: messages["de-CH"] };
const en: ServerI18n = { locale: "en", t: messages.en };
const MEASURES: Measures = {
  protein: { value: 37, grams: 47.6 },
  fibre: { value: 3.1, grams: 15.9 },
  produce: { value: 180, grams: 180 },
  saturatedFat: { value: 7, grams: 4.04 },
  kcal: { value: 1520, grams: null },
};

test("a value has the unit of its category", () => {
  expect(CATEGORIES.map((category) => amountText(category, (MEASURES[category] as { value: number }).value, de))).toEqual([
    "37 %", "3.1 g", "180 g", "7 %", "1’520 kcal",
  ].map(joined));
  expect(amountText("protein", 37, en)).toBe("37%");
});

test("what else is in a serving stands beside it, without saying the same twice", () => {
  expect(CATEGORIES.map((category) => detailText(category, MEASURES, de))).toEqual([
    "48 g, 1’520 kcal", "16 g, 1’520 kcal", "1’520 kcal", "4 g, 1’520 kcal", "48 g Protein",
  ].map(joined));
  // Below 10 g, a tenth makes a difference.
  expect(detailText("saturatedFat", { ...MEASURES, saturatedFat: { value: 7, grams: 0.66 } }, de)).toBe(joined("0.7 g, 1’520 kcal"));
  // The weight of the vegetables is known, but not the energy of the rest.
  expect(detailText("produce", { ...MEASURES, kcal: { gap: "values", lines: 1 } }, de)).toBe("");
  expect(detailText("kcal", { ...MEASURES, protein: { gap: "values", lines: 1 } }, de)).toBe("");
});

test("the limit of a category is named with its unit, and energy has none", () => {
  expect(CATEGORIES.map((category) => limitText(category, de))).toEqual([
    "Proteinreich ab 20 %", "Viele Ballaststoffe ab 3 g", "Viel ab 240 g", "Wenig bis 10 %", null,
  ].map((text) => text && joined(text)));
});

test("why a recipe has no place is said in words", () => {
  expect(gapText({ gap: "values", lines: 1 }, de)).toBe("Von 1 Zutat fehlt die Angabe");
  expect(gapText({ gap: "values", lines: 2 }, de)).toBe("Von 2 Zutaten fehlt die Angabe");
  expect(gapText({ gap: "servings" }, de)).toBe("Portionen fehlen");
  expect(gapText({ gap: "ingredients" }, de)).toBe("Zutaten fehlen");
  expect(gapText({ gap: "energy" }, de)).toBe("Hat fast keine Kalorien");
});

describe("the address of the list", () => {
  test("names what somebody wants to see, and leads back to it", () => {
    for (const category of CATEGORIES) {
      const query = new URL(addressOf({ search: "", isAtHome: false, category }), "https://example.org").searchParams;
      expect(categoryOf(query.get("nach"))).toBe(category);
    }
    expect(addressOf({ search: "rote linsen", isAtHome: true, category: "protein" })).toBe("/rezepte?nach=protein&da=1&suche=rote+linsen");
    expect(addressOf({ search: "", isAtHome: false, category: null })).toBe("/rezepte");
  });

  test("with a category that does not exist shows all recipes", () => {
    for (const name of [null, "", "gesund", "__proto__", ["protein"]]) expect(categoryOf(name)).toBeNull();
  });
});
