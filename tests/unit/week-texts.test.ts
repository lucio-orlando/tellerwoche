import { expect, test } from "vitest";
import { eatersText, known, portions, whenText } from "@/app/(app)/plan/texts";
import type { Meal, Person } from "@/app/(app)/plan/week-data";
import type { I18n } from "@/i18n/client";
import { messages } from "@/messages";

const de: I18n = { locale: "de-CH", t: messages["de-CH"] };
const en: I18n = { locale: "en", t: messages.en };
const person = (name: string, isRemoved = false): Person => ({ id: name, name, isRemoved, goals: null });
const [anna, beat, mia, luca, lea] = ["Anna", "Beat", "Mia", "Luca", "Lea"].map((name) => person(name)) as [Person, Person, Person, Person, Person];
const eatenBy = (eaters: Person[], guests = 0) =>
  ({ type: "recipe", guests, eaters: eaters.map(({ id }) => ({ personId: id, share: 1, grams: null })) }) as Meal;

test.each([
  ["everybody", [anna, beat, mia], [anna, beat, mia], 0, "Alle"],
  ["a few by name", [anna, beat], [anna, beat, mia], 0, "Anna und Beat"],
  ["one missing in a large household", [anna, beat, mia, luca], [anna, beat, mia, luca, lea], 0, "Ohne Lea"],
  ["the only one there is", [anna], [anna], 0, ""],
  ["the only one, with guests", [anna], [anna], 2, "2 Gäste"],
  ["only guests", [], [anna, beat], 1, "1 Gast"],
  ["nobody", [], [anna, beat], 0, "Zum Vorkochen"],
])("who eats: %s", (_case, eaters, people, guests, text) => {
  expect(eatersText(eatenBy(eaters, guests), people, de)).toBe(text);
});

test("whoever has left is named, and not part of everybody", () => {
  const gone = person("Tim", true);
  expect(eatersText(eatenBy([anna, gone]), [anna, gone], de)).toBe("Anna und Tim (nicht mehr im Haushalt)");
  expect(eatersText(eatenBy([anna, beat]), [anna, beat, gone], de)).toBe("Alle");
});

test("portions read the way people say them", () => {
  const forms = messages["de-CH"].recipes.servings;
  expect(portions(forms, 0.5, de)).toBe("½ Portion");
  expect(portions(forms, 1.25, de)).toBe("1¼ Portionen");
  expect(portions(forms, 1.13, de)).toBe("1.1 Portionen");
});

test("a number that lacks something says so", () => {
  expect(known(1234.4, true, de)).toBe("1’234");
  expect(known(1234.4, false, de)).toBe("mind. 1’234");
});

test("only German keeps the capital letter of a meal", () => {
  const when = { date: "2026-12-29", slot: "abendessen" as const };
  expect(whenText(when, de)).toBe("Dienstag, Abendessen");
  expect(whenText(when, en)).toBe("Tuesday, dinner");
});
