import { expect, test } from "vitest";
import {
  besideMainText, doubtsOfDay, doubtsText, eatersText, energyText, known, mealForText, nutrientText, occasionsText, otherNutrientsText, portions, statusText, whenText,
} from "@/app/(app)/plan/texts";
import type { Meal, Person, PersonTotal } from "@/app/(app)/plan/week-data";
import type { I18n } from "@/i18n/client";
import { messages } from "@/messages";
import { joined } from "./grams";

const de: I18n = { locale: "de-CH", t: messages["de-CH"] };
const en: I18n = { locale: "en", t: messages.en };
const person = (name: string, isRemoved = false): Person => ({ id: name, name, isRemoved, goals: null });
const [anna, beat, mia, luca, lea] = ["Anna", "Beat", "Mia", "Luca", "Lea"].map((name) => person(name)) as [Person, Person, Person, Person, Person];
const eatenBy = (eaters: Person[], guests = 0) =>
  ({ type: "recipe", guests, eaters: eaters.map(({ id }) => ({ personId: id, share: 1, grams: null })) }) as Meal;

test.each([
  ["everybody", [anna, beat, mia], [anna, beat, mia], 0, "alle"],
  ["a few by name", [anna, beat], [anna, beat, mia], 0, "Anna und Beat"],
  ["one missing in a large household", [anna, beat, mia, luca], [anna, beat, mia, luca, lea], 0, "ohne Lea"],
  ["the only one there is", [anna], [anna], 0, ""],
  ["everybody with guests", [anna, beat, mia], [anna, beat, mia], 2, "alle und 2 Gäste"],
  ["one missing, but with guests", [anna, beat, mia, luca], [anna, beat, mia, luca, lea], 1, "ohne Lea · 1 Gast"],
  ["the only one, with guests", [anna], [anna], 2, "2 Gäste"],
  ["only guests", [], [anna, beat], 1, "1 Gast"],
  ["nobody", [], [anna, beat], 0, "zum Vorkochen"],
])("who eats: %s", (_case, eaters, people, guests, text) => {
  expect(eatersText(eatenBy(eaters, guests), people, de)).toBe(text);
});

test("the main dish says in one sentence when it is and for whom", () => {
  const read = (eaters: Person[], people: Person[], guests = 0, { locale, t }: I18n = de) =>
    mealForText({ ...eatenBy(eaters, guests), slot: "abendessen" }, people, { locale, t });
  const five = [anna, beat, mia, luca, lea];
  expect(read([anna, beat, mia], [anna, beat, mia])).toBe("Abendessen für alle");
  expect(read([anna, beat, mia], [anna, beat, mia], 2)).toBe("Abendessen für alle und 2 Gäste");
  expect(read([anna, beat], [anna, beat, mia])).toBe("Abendessen für Anna und Beat");
  expect(read([anna, beat, mia, luca], five)).toBe("Abendessen ohne Lea");
  expect(read([anna], [anna])).toBe("Abendessen");
  expect(read([], [anna, beat])).toBe("Abendessen zum Vorkochen");
  expect(read([anna, beat, mia], [anna, beat, mia], 0, en)).toBe("Dinner for everyone");
});

test("a closed day names the one other meal, or says how many more there are", () => {
  const people = [anna, beat, mia];
  const meal = (title: string, slot: Meal["slot"], more: Partial<Meal> = {}) =>
    ({ ...eatenBy(people), title, slot, status: "planned", ...more }) as Meal;
  const dinner = meal("Rösti", "abendessen");
  const oats = meal("Birchermüesli", "fruehstueck");
  const read = (main: Meal, ...others: Meal[]) => besideMainText(main, [...others, main], people, de);
  expect(read(dinner)).toBe("alle");
  expect(read(oats)).toBe("morgens, alle");
  expect(read(dinner, oats)).toBe("morgens Birchermüesli");
  expect(read(dinner, oats, meal("Salat", "mittagessen"))).toBe("und 2 weitere Mahlzeiten");
  const leftover = meal("Dal", "mittagessen", { type: "leftover", source: { date: "2026-12-24" } } as Partial<Meal>);
  expect(read(dinner, leftover)).toBe("mittags Rest vom Donnerstag");
  expect(read(leftover)).toBe("mittags, Rest vom Donnerstag, alle");
  // What was skipped is no meal any more.
  expect(read(dinner, { ...oats, status: "skipped" })).toBe("alle");
  expect(read({ ...dinner, status: "skipped" })).toBe("Ausgefallen");
});

test("whoever has left is named, and not part of everybody", () => {
  const gone = person("Tim", true);
  expect(eatersText(eatenBy([anna, gone]), [anna, gone], de)).toBe("Anna und Tim (nicht mehr im Haushalt)");
  expect(eatersText(eatenBy([anna, beat]), [anna, beat, gone], de)).toBe("alle");
});

test("portions read the way people say them", () => {
  const forms = messages["de-CH"].recipes.servings;
  const read = (servings: number) => portions(forms, servings, de);
  expect([0.75, 1.25, 0.5, 2.5].map(read)).toEqual(["0.75 Portionen", "1.25 Portionen", "0.5 Portionen", "2.5 Portionen"]);
  expect([1.13, 0.87, 0.26].map(read)).toEqual(["1.1 Portionen", "0.9 Portionen", "0.3 Portionen"]);
  expect([1, 0.9999, 2, 0].map(read)).toEqual(["1 Portion", "1 Portion", "2 Portionen", "0 Portionen"]);
  expect(portions(messages.es.recipes.servings, 0.75, { locale: "es", t: messages.es })).toBe("0,75 raciones");
  // In French, everything below two is one.
  const french = (servings: number) => portions(messages.fr.recipes.servings, servings, { locale: "fr", t: messages.fr });
  expect([0.75, 1, 1.5, 2].map(french)).toEqual(["0,75 portion", "1 portion", "1,5 portion", "2 portions"]);
});

test("a number that lacks something says so", () => {
  expect(known(1234.4, true, de)).toBe("1’234");
  expect(known(1234.4, false, de)).toBe("mind. 1’234");
  // Nothing is known, so there is nothing to say.
  expect(known(0, false, de)).toBeNull();
  expect(known(0.4, false, de)).toBeNull();
  expect(known(0, true, de)).toBe("0");
});

const dayOf = (kcal: number, doubts: Partial<Record<"missing" | "uncertain" | "uncounted", number>> = {}): PersonTotal => {
  const { missing = 0, uncertain = 0, uncounted = 0 } = doubts;
  return { personId: "Anna", total: { macros: { kcal, protein: 72, fat: 75, carbs: 0 }, missing }, uncertain, uncounted };
};
const goals = { kcal: 2000, protein: 130, fat: 90, carbs: null };

test("a number of a day says that it is too low", () => {
  expect(energyText(dayOf(1135), goals, de)).toBe("1’135 von 2’000");
  expect(energyText(dayOf(1135, { missing: 1 }), goals, de)).toBe("mind. 1’135 von 2’000");
  expect(energyText(dayOf(1135, { uncounted: 1 }), null, de)).toBe("mind. 1’135");
  expect(energyText(dayOf(0, { uncounted: 1 }), goals, de)).toBeNull();
  expect(nutrientText(dayOf(1135), "protein", goals, de)).toBe("72 von 130");
  expect(nutrientText(dayOf(1135, { missing: 1 }), "protein", goals, de)).toBe("mind. 72 von 130");
  expect(nutrientText(dayOf(1135, { missing: 1 }), "protein", null, de)).toBe("mind. 72");
  expect(nutrientText(dayOf(1135, { missing: 1 }), "carbs", null, de)).toBeNull();
});

test("fat and carbohydrates are for those who have a goal for them", () => {
  expect(otherNutrientsText(dayOf(1135), goals, de)).toBe(joined("75 von 90 g Fett"));
  expect(otherNutrientsText(dayOf(1135, { missing: 1 }), { ...goals, carbs: 200 }, de)).toBe(joined("mind. 75 von 90 g Fett"));
  expect(otherNutrientsText(dayOf(1135), { ...goals, carbs: 200 }, de)).toBe(joined("75 von 90 g Fett · 0 von 200 g Kohlenhydrate"));
  expect(otherNutrientsText(dayOf(1135), null, de)).toBe("");
});

test("why numbers are too low is said once for everybody", () => {
  expect(doubtsOfDay([dayOf(900, { missing: 1 }), dayOf(800, { missing: 2, uncertain: 1 }), dayOf(700)], de))
    .toBe("Von 2 Zutaten fehlen die Nährwerte · 1 Zutat ist nur vermutet");
  expect(doubtsOfDay([dayOf(900), dayOf(700)], de)).toBe("");
  // Whoever has no number at all has the reason below the name.
  expect(doubtsOfDay([dayOf(900), dayOf(0, { uncounted: 1 })], de)).toBe("");
});

test("only German keeps the capital letter of a meal", () => {
  const when = { date: "2026-12-29", slot: "abendessen" as const };
  expect(whenText(when, de)).toBe("Dienstag, Abendessen");
  expect(whenText(when, en)).toBe("Tuesday, dinner");
});

test("a day outside the week in view comes with its date", () => {
  const when = { date: "2027-01-05", slot: "abendessen" as const };
  expect(whenText(when, de, "2027-01-04")).toBe("Dienstag, Abendessen");
  expect(whenText(when, de, "2026-12-28")).toBe("Dienstag, 5.\u00a0Januar, Abendessen");
  expect(whenText(when, en, "2026-12-28")).toBe("Tuesday 5\u00a0January, dinner");
  expect(occasionsText([when, { ...when, date: "2026-12-30" }], de, "2026-12-28")).toBe("Dienstag, 5.\u00a0Januar, Abendessen und Mittwoch, Abendessen");
});

test("everything that makes a number doubtful is said in one line", () => {
  expect(doubtsText({ missing: 2, uncertain: 1 }, de)).toBe("Von 2 Zutaten fehlen die Nährwerte · 1 Zutat ist nur vermutet");
  expect(doubtsText({ missing: 0, uncertain: 0, uncounted: 1 }, de)).toBe("1 Mahlzeit nicht gezählt");
  expect(doubtsText({ missing: 0, uncertain: 0 }, de)).toBe("");
});

test("only a dish is cooked, everything else is eaten", () => {
  const read = (type: Meal["type"]) => statusText("cooked", { type }, de);
  expect((["recipe", "leftover", "food", "note"] as const).map(read)).toEqual(["Gekocht", "Gegessen", "Gegessen", "Gegessen"]);
  expect((["planned", "skipped"] as const).map((status) => statusText(status, { type: "note" }, de))).toEqual(["Geplant", "Ausgefallen"]);
});
