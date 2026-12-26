import { describe, expect, test } from "vitest";
import { type AtHome, atHomeOf, inShort, type KitchenFood, leftAfter, type RecipeLine } from "@/domain/at-home";
import type { Need } from "@/domain/needs";
import type { Stock } from "@/domain/stock";

const VALUES = { kcal: 100, protein: 1, fat: 1, carbs: 1 };
const NO_VALUES = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
const food = (id: string, given: Partial<KitchenFood> = {}): KitchenFood => ({
  id, name: id, section: "vorrat", tracking: "amount", per100g: VALUES, portions: [], ...given,
});
const FOODS = new Map(
  [
    food("Reis"), food("Linsen"), food("Mehl"), food("Zucker"), food("Lauch", { portions: [{ unit: "stueck", grams: 200 }] }),
    food("Milch", { section: "milch_eier", tracking: "simple" }), food("Ei", { section: "milch_eier", tracking: "simple" }),
    food("Salz", { section: "gewuerze_oel", tracking: "simple", per100g: NO_VALUES }), food("Curry", { section: "gewuerze_oel", tracking: "simple" }),
    food("Wasser", { section: "getraenke", tracking: "simple", per100g: NO_VALUES }),
  ].map((one) => [one.id, one]),
);
const LOOKED = new Date("2027-01-04T06:00:00Z");
const amount = (grams: number, doubtful = false): Stock => ({ grams, state: null, confirmedAt: LOOKED, doubtful });
const state = (said: "have" | "low" | "out", doubtful = false): Stock => ({ grams: 0, state: said, confirmedAt: LOOKED, doubtful });
const NEVER: Stock = { grams: 0, state: null, confirmedAt: null, doubtful: true };

/** 100 g of each, unless said otherwise. */
const line = (name: string, grams: number | null = 100): RecipeLine => ({ food: FOODS.get(name) ?? null, text: name, grams });
const look = (lines: RecipeLine[], left: Record<string, Stock>) => atHomeOf(lines, { foods: FOODS, left: new Map(Object.entries(left)) });
const lines = (...names: string[]) => names.map((name) => line(name));
const toTaste = (name: string): RecipeLine => ({ ...line(name, null), isToTaste: true });
const ALL: AtHome = { missing: [], unclear: 0, isSure: true, isAnyKnown: true, canBeKnown: true, isMainThere: true, isNearlyAll: true };

describe("what is at home for a recipe", () => {
  test("everything, or what is missing in the order of the recipe", () => {
    expect(look(lines("Reis", "Linsen"), { Reis: amount(100), Linsen: amount(500) })).toEqual(ALL);
    expect(look(lines("Reis", "Linsen", "Mehl"), { Reis: amount(99), Linsen: amount(100), Mehl: amount(0) })).toEqual({
      ...ALL, missing: ["Reis", "Mehl"], isNearlyAll: false,
    });
  });

  test("four of five are nearly everything, three of four are not", () => {
    const left = { Reis: amount(100), Linsen: amount(100), Mehl: amount(100), Zucker: amount(100) };
    expect(look(lines("Lauch", "Reis", "Linsen", "Mehl", "Zucker"), left)).toEqual({ ...ALL, missing: ["Lauch"] });
    expect(look(lines("Lauch", "Reis", "Linsen", "Mehl"), left)).toMatchObject({ missing: ["Lauch"], isNearlyAll: false });
  });

  test("a food counts once, with all that the recipe needs of it", () => {
    expect(look([line("Reis", 60), line("Reis", 60)], { Reis: amount(100) }).missing).toEqual(["Reis"]);
    expect(look([line("Reis", 50), line("Reis", 50)], { Reis: amount(100) })).toEqual(ALL);
  });

  test("a bit less than a whole piece is enough, as on the shopping list", () => {
    expect(look([line("Lauch", 420)], { Lauch: amount(400) })).toEqual(ALL);
    expect(look([line("Lauch", 500)], { Lauch: amount(400) }).missing).toEqual(["Lauch"]);
  });

  test("doubtful stock counts as there, but nobody is sure", () => {
    expect(look(lines("Reis"), { Reis: amount(100, true) })).toEqual({ ...ALL, isSure: false });
    expect(look(lines("Milch"), { Milch: state("have", true) })).toEqual({ ...ALL, isSure: false });
    // What is missing anyway makes nothing else doubtful.
    expect(look(lines("Mehl", "Reis"), { Mehl: amount(20, true), Reis: amount(100) })).toMatchObject({ missing: ["Mehl"], isSure: true });
  });

  test("a simply tracked food is there unless somebody has said that it is gone", () => {
    expect(look(lines("Reis", "Milch"), { Reis: amount(100), Milch: state("out") }).missing).toEqual(["Milch"]);
    expect(look(lines("Reis", "Milch"), { Reis: amount(100), Milch: NEVER })).toEqual({ ...ALL, isSure: false });
    expect(look(lines("Reis", "Milch"), { Reis: amount(100) })).toEqual({ ...ALL, isSure: false });
  });

  test("of what is low there is some, but perhaps not enough", () => {
    expect(look(lines("Reis", "Milch"), { Reis: amount(100), Milch: state("low") })).toEqual({ ...ALL, isSure: false });
    // Whoever has said so of a spice has looked.
    expect(look(lines("Reis", "Curry"), { Reis: amount(100), Curry: state("low") })).toEqual({ ...ALL, isSure: false });
  });

  test("nobody doubts spices and water, which are only missing if somebody has said so", () => {
    expect(look(lines("Reis", "Salz", "Curry", "Wasser"), { Reis: amount(100), Salz: state("have", true) })).toEqual(ALL);
    expect(look(lines("Reis", "Curry"), { Reis: amount(100), Curry: state("out") }).missing).toEqual(["Curry"]);
  });

  test("without its main ingredient, a recipe is not nearly there", () => {
    const left = { Reis: amount(500), Linsen: amount(500), Mehl: amount(500), Zucker: amount(500) };
    const others = lines("Reis", "Linsen", "Mehl", "Zucker");
    expect(look([line("Lauch", 101), ...others], left)).toEqual({ ...ALL, missing: ["Lauch"], isMainThere: false, isNearlyAll: false });
    // One of two that weigh the same is there.
    expect(look([line("Lauch", 100), ...others], left)).toMatchObject({ missing: ["Lauch"], isMainThere: true, isNearlyAll: true });
    // A food weighs what all its lines weigh.
    expect(look([line("Lauch", 60), line("Lauch", 60), ...others], left)).toMatchObject({ isMainThere: false });
    // Nobody makes a soup of water.
    expect(look([line("Wasser", 1000), line("Lauch", 400), ...others], left)).toMatchObject({ isMainThere: false });
  });

  test("what is added to taste is there if there is some, missing if it is known to be gone, and unclear otherwise", () => {
    const rice = { Reis: amount(100) };
    const some = lines("Reis");
    expect(look([...some, toTaste("Lauch")], { ...rice, Lauch: amount(5) })).toEqual(ALL);
    expect(look([...some, toTaste("Lauch")], { ...rice, Lauch: amount(5, true) })).toEqual({ ...ALL, isSure: false });
    expect(look([...some, toTaste("Lauch")], { ...rice, Lauch: amount(0) })).toMatchObject({ missing: ["Lauch"], unclear: 0, isMainThere: true });
    expect(look([...some, toTaste("Lauch")], rice)).toMatchObject({ missing: [], unclear: 1 });
    // Nobody knows whether it is really gone.
    expect(look([...some, toTaste("Lauch")], { ...rice, Lauch: amount(0, true) })).toMatchObject({ missing: [], unclear: 1 });
    // Spices are there as long as nobody has said otherwise.
    expect(look([...some, toTaste("Salz")], rice)).toEqual(ALL);
    expect(look([...some, toTaste("Salz")], { ...rice, Salz: state("out") }).missing).toEqual(["Salz"]);
  });

  test("what is added to taste and nobody knows is unclear", () => {
    const decoration: RecipeLine = { food: null, text: "Deko", grams: null, isToTaste: true };
    expect(look([...lines("Reis", "Linsen", "Mehl", "Zucker"), decoration], { Reis: amount(100), Linsen: amount(100), Mehl: amount(100), Zucker: amount(100) })).toEqual({ ...ALL, unclear: 1 });
    expect(look([line("Reis"), decoration], { Reis: amount(100) })).toEqual({ ...ALL, unclear: 1, isNearlyAll: false });
  });

  test("stock can only tell more about a recipe with a food that is not taken for granted", () => {
    expect(look(lines("Reis"), {})).toMatchObject({ isAnyKnown: false, canBeKnown: true });
    expect(look([toTaste("Lauch")], {})).toMatchObject({ isAnyKnown: false, canBeKnown: true });
    for (const some of [[], [line("Reis", null)], [line("2 EL Zauberpulver", null)], lines("Salz", "Wasser")]) {
      expect(look(some, { Reis: amount(100) })).toMatchObject({ isAnyKnown: false, canBeKnown: false });
    }
  });

  test("a food that is weighed as well counts once", () => {
    expect(look([line("Reis"), toTaste("Reis")], { Reis: amount(100) })).toEqual(ALL);
    expect(look([line("Reis"), toTaste("Reis")], { Reis: amount(0) }).missing).toEqual(["Reis"]);
    expect(look([toTaste("Lauch"), toTaste("Lauch"), line("Reis")], { Reis: amount(100), Lauch: amount(0) }).missing).toEqual(["Lauch"]);
  });

  test("without anything that somebody has entered, nothing is nearly there", () => {
    const nothing = { isAnyKnown: false, isNearlyAll: false };
    expect(look(lines("Milch", "Ei", "Salz"), {})).toMatchObject(nothing);
    expect(look(lines("Lauch", "Milch", "Ei", "Salz", "Curry"), { Salz: state("have") })).toMatchObject({ ...nothing, missing: ["Lauch"] });
    expect(look([], {})).toMatchObject(nothing);
  });

  test("a line that nobody can weigh is neither there nor missing", () => {
    const left = { Reis: amount(100), Linsen: amount(100), Mehl: amount(100), Zucker: amount(100) };
    const unknown = line("2 EL Zauberpulver", null);
    expect(look([...lines("Reis", "Linsen", "Mehl", "Zucker"), unknown], left)).toEqual({ ...ALL, unclear: 1 });
    expect(look([...lines("Reis", "Linsen", "Mehl"), line("Zucker", null)], left)).toEqual({ ...ALL, unclear: 1, isNearlyAll: false });
  });
});

describe("what is left after other meals", () => {
  const need = (name: string, needed: number): Need => ({ food: FOODS.get(name)!, needed, usualGrams: null, mealIds: ["m1"] });

  test("takes off what they need, and never more than there is", () => {
    const stocks = new Map([["Reis", amount(500, true)], ["Mehl", amount(100)], ["Linsen", amount(50)], ["Milch", state("low")]]);
    const left = leftAfter(stocks, [need("Reis", 200), need("Mehl", 300), need("Milch", 0), need("Zucker", 5)]);
    expect(Object.fromEntries(left)).toEqual({ Reis: amount(300, true), Mehl: amount(0), Linsen: amount(50), Milch: state("low") });
  });
});

describe("names as people use them", () => {
  test("end before the details of the source", () => {
    const short = inShort(["Rahm, Durchschnitt", "Kuchenteig, Vollkorn (mit Butter), ungebacken", "Apfelmus (Konserve)", "Reis"]);
    expect(["Rahm, Durchschnitt", "Kuchenteig, Vollkorn (mit Butter), ungebacken", "Apfelmus (Konserve)", "Reis"].map(short)).toEqual([
      "Rahm", "Kuchenteig", "Apfelmus", "Reis",
    ]);
  });

  test("stay whole if another food would be called the same", () => {
    const short = inShort(["Peperoni, rot", "Peperoni, gelb", "Rahm, Durchschnitt", "Rahm, Durchschnitt", "Reis", "Reis, parboiled"]);
    expect(["Peperoni, rot", "Rahm, Durchschnitt", "Reis, parboiled"].map(short)).toEqual(["Peperoni, rot", "Rahm", "Reis, parboiled"]);
  });
});
