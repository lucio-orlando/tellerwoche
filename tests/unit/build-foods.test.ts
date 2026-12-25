import { readFile } from "node:fs/promises";
import { readSheet } from "read-excel-file/node";
import { beforeAll, describe, expect, test } from "vitest";
import type { FoodData } from "@/db/seed-foods";
import { candidatesOf } from "@/domain/food-words";
import { convertFoods, print } from "../../scripts/foods/convert";
import type { Cell } from "../../scripts/foods/read-source";

const TITLE = "Schweizer Nährwertdatenbank – Generische Lebensmittel V 7.1 (01.07.2026)";
const HEADER = [
  "ID", "Name", "Synonyme", "Kategorie", "Dichte", "Bezugseinheit", "Energie, Kilokalorien (kcal)",
  "Herleitung des Wertes", "Fett, total (g)", "Herleitung des Wertes", "Kohlenhydrate, verfügbar (g)", "Protein (g)",
];
type Row = { id?: number; name?: string; synonyms?: string; category?: string; density?: Cell; base?: string; values?: Cell[] };

/** A sheet like the source's. The values are kcal, fat, carbs and protein. */
const sheet = (...foods: Row[]): Cell[][] => [
  [TITLE],
  [],
  HEADER,
  ...foods.map(({ id = 1, name = "Apfel, roh", synonyms = null, category = "Früchte/Früchte frisch", density = null,
    base = "pro 100g essbarer Anteil", values = [52, 0.3, 11.6, 0.3] }) =>
    [id, name, synonyms, category, density, base, values[0]!, "Analyse", values[1]!, "Analyse", values[2]!, values[3]!]),
];
const convert = (...foods: Row[]) => convertFoods(sheet(...foods), {}, []);
const only = (food: Row) => convert(food).data.foods[0]!;

describe("the ten foods of the sample", () => {
  let result: ReturnType<typeof convertFoods>;
  beforeAll(async () => {
    const rows = (await readSheet("tests/fixtures/swiss-foods.xlsx", "Generische Lebensmittel")) as Cell[][];
    result = convertFoods(rows, {}, []);
  });
  const named = (name: string) => result.data.foods.find(({ sourceName }) => sourceName === name)!;

  test("have energy, protein, fat and carbohydrates per 100 g", () => {
    expect(result.data.foods).toHaveLength(10);
    expect(result.skipped).toEqual([]);
    expect(named("Poulet, Brust, ohne Haut, roh").per100g).toEqual({ kcal: 107, protein: 24.6, fat: 1, carbs: 0 });
    expect(named("Reis poliert, trocken").per100g).toEqual({ kcal: 352, protein: 7.4, fat: 0.9, carbs: 78 });
  });

  test("count traces and amounts too small to measure as nothing", () => {
    expect(named("Maisstärke").per100g.fat).toBe(0);
    expect(named("Schalotte, roh").per100g.fat).toBe(0);
  });

  test("keep the source's name and get a shorter one", () => {
    expect(named("Zwiebel, roh").name).toBe("Zwiebel");
    expect(named("Reis poliert, trocken").name).toBe("Reis poliert");
    expect(named("Reis poliert, gekocht in Salzwasser (unjodiert)").name).toBe("Reis poliert, gekocht in Salzwasser");
  });

  test("know the weight of a millilitre where the source has a density", () => {
    expect(named("Olivenöl").portions).toEqual([{ unit: "ml", grams: 0.92 }]);
    expect(named("Apfel, roh").portions).toEqual([]);
  });

  test("carry the source's credit", () => {
    expect(result.data.source).toMatchObject({ title: "Schweizer Nährwertdatenbank", version: "7.1" });
  });
});

describe("values", () => {
  test.each(["Sp.", "Spuren", "<0.5"])("%s is nothing", (trace) => {
    expect(only({ values: [10, trace, 1, 1] }).per100g.fat).toBe(0);
  });

  test.each([["k.A."], [""], [null]])("a food with %j is skipped and reported", (value) => {
    const { data, skipped } = convert({ id: 7, values: [10, 1, 1, value] }, { id: 8, name: "Birne, roh" });
    expect(data.foods.map(({ id }) => id)).toEqual([8]);
    expect(skipped).toEqual([{ id: 7, name: "Apfel, roh", reason: "no value for Protein (g)" }]);
  });

  test("anything else stops the conversion", () => {
    expect(() => convert({ values: ["viel", 1, 1, 1] })).toThrow('Unknown value "viel"');
  });

  test("values per 100 ml become values per 100 g", () => {
    const drink = { base: "pro 100ml", values: [52, 0, 13, 0] };
    expect(only({ ...drink, density: 1.04 }).per100g).toEqual({ kcal: 50, protein: 0, fat: 0, carbs: 12.5 });
    expect(convert(drink).skipped).toMatchObject([{ reason: "given per 100 ml without a density" }]);
    expect(() => convert({ base: "pro Stück" })).toThrow('Unknown reference amount "pro Stück"');
  });
});

test("a weight of our own replaces the density of the source", () => {
  const piece = { food: 1, source: "Mehl", unit: "ml", grams: 0.6 };
  const { foods } = convertFoods(sheet({ id: 1, name: "Mehl", density: 0.5 }), {}, [piece]).data;
  expect(foods[0]!.portions).toEqual([{ unit: "ml", grams: 0.6 }]);
});

test("fruit is tracked simply, dried fruit in the cupboard as well", () => {
  expect(only({ name: "Dattel, getrocknet", category: "Früchte/Früchte getrocknet" })).toMatchObject({
    section: "vorrat",
    tracking: "simple",
  });
});

describe("the layout", () => {
  test("columns are found by their header, in any order", () => {
    const turned = sheet({}).map((row) => (row.length > 1 ? row.toReversed() : row));
    expect(convertFoods(turned, {}, [])).toEqual(convert({}));
  });

  test("missing columns are named", () => {
    const rows = sheet({});
    rows[2] = HEADER.map((title) => (title === "Protein (g)" || title === "Dichte" ? "Neu" : title));
    expect(() => convertFoods(rows, {}, [])).toThrow("Columns not found: Dichte, Protein (g)");
  });

  test("another version or another file is refused, as the credit names the version", () => {
    for (const title of [TITLE.replace("7.1", "8.0"), "Umsatz"]) {
      expect(() => convertFoods([[title], ...sheet({}).slice(1)], {}, [])).toThrow("Expected Schweizer");
    }
  });
});

describe("names and terms", () => {
  test("only the plain food gets the short name if several would share it", () => {
    const names = convert(
      { id: 1, name: "Ruchbrot", category: "Brote, Flocken und Frühstückscerealien/Brote und Brotwaren" },
      { id: 2, name: "Ruchbrot (mit Salz)", category: "Brote, Flocken und Frühstückscerealien/Brote und Brotwaren" },
    ).data.foods.map(({ name }) => name);
    expect(names).toEqual(["Ruchbrot", "Ruchbrot (mit Salz)"]);
  });

  test("a word of several foods is only a suggestion, and for the raw one", () => {
    const { foods } = convert(
      { id: 1, name: "Kalb, Schnitzel, gebraten", synonyms: "Plätzli" },
      { id: 2, name: "Rind, Eckstück, roh", synonyms: "Plätzli;Steak" },
    ).data;
    expect(foods[0]!.terms).toMatchObject({ plätzli: "search" });
    expect(foods[1]!.terms).toMatchObject({ plätzli: "suggest", steak: "same", rind: "suggest", "rind eckstück": "same" });
  });

  test("decisions come first and need the food they were made for", () => {
    const rows = sheet({ id: 1, name: "Rahm (Durchschnitt)" }, { id: 2, name: "Vollrahm" });
    const decide = (source: string) => convertFoods(rows, { 2: { source, same: ["Rahm"], suggest: ["Obers"] } }, []);
    const [average, cream] = decide("Vollrahm").data.foods;
    expect(cream!.terms).toMatchObject({ rahm: "same", obers: "suggest" });
    expect(average!.terms.rahm).toBe("search");
    expect(() => decide("Magermilch")).toThrow('Not in the source: 2 "Magermilch"');
  });

  test("a word can be kept for typing only", () => {
    const rows = sheet({ id: 1, name: "Wurst, vegan" });
    const { foods } = convertFoods(rows, { 1: { source: "Wurst, vegan", search: ["Wurst"] } }, []).data;
    expect(foods[0]!.terms).toEqual({ "wurst vegan": "same", wurst: "search" });
  });

  test("one word cannot be decided for two foods", () => {
    const rows = sheet({ id: 1, name: "Halbrahm" }, { id: 2, name: "Vollrahm" });
    const decisions = { 1: { source: "Halbrahm", suggest: ["Rahm"] }, 2: { source: "Vollrahm", same: ["Rahm"] } };
    expect(() => convertFoods(rows, decisions, [])).toThrow('"rahm" (1, 2)');
  });
});

describe("the data that the app ships", () => {
  let data: FoodData;
  let known: Map<string, { name: string; certain: boolean }>;
  beforeAll(async () => {
    data = JSON.parse(await readFile("data/foods.json", "utf8"));
    known = new Map(
      data.foods.flatMap(({ name, terms }) =>
        Object.entries(terms)
          .filter(([, use]) => use !== "search")
          .map(([term, use]) => [term, { name, certain: use === "same" }] as const),
      ),
    );
  });
  const answer = (word: string) => {
    const found = candidatesOf(word).find(({ term }) => known.has(term));
    const food = found && known.get(found.term)!;
    return food ? `${found.whole && food.certain ? "=" : "?"} ${food.name}` : null;
  };

  test("is complete, plausible and has names that nobody can mix up", () => {
    expect(data.foods).toHaveLength(1216);
    expect(new Set(data.foods.map(({ name }) => name)).size).toBe(1216);
    for (const { per100g, portions, name } of data.foods) {
      const { kcal, protein, fat, carbs } = per100g;
      expect(kcal, name).toBeLessThanOrEqual(900);
      expect(Math.min(kcal, protein, fat, carbs), name).toBeGreaterThanOrEqual(0);
      expect(protein + fat + carbs, name).toBeLessThanOrEqual(102);
      expect(new Set(portions.map(({ unit }) => unit)).size, name).toBe(portions.length);
      for (const { grams } of portions) expect(grams, name).toBeGreaterThan(0);
    }
  });

  test("gives each word to one food at most", () => {
    const words = data.foods.flatMap(({ terms }) => Object.entries(terms).filter(([, use]) => use !== "search"));
    expect(new Set(words.map(([word]) => word)).size).toBe(words.length);
  });

  test("is printed the way it was built", () => {
    expect(JSON.parse(print(data))).toEqual(data);
  });

  // "=" is certain, "?" is a suggestion for a person to check.
  test.each([
    ["Zwiebeln", "= Zwiebel"], ["Pouletbrust", "= Pouletbrust"], ["Rahm", "= Vollrahm"], ["Vollrahm", "= Vollrahm"],
    ["Butter", "= Butter"], ["Mehl", "= Mehl"], ["Eier", "= Ei"], ["Rüebli", "= Karotte"], ["Peterli", "= Petersilie"],
    ["Olivenöl", "= Olivenöl"], ["Rapsöl", "= Rapsöl"], ["Lauch", "= Lauch"], ["Knoblauch", "= Knoblauch"],
    ["Tomatenpüree", "= Tomatenpüree"], ["Kabis", "= Weisskohl"], ["Nüsslisalat", "= Nüsslisalat"],
    ["Zucchini", "= Zucchetti"], ["Brokkoli", "= Broccoli"], ["Kokosmilch", "= Kokosmilch"], ["Milch", "= Milch"],
    ["Erdnussbutter", "= Erdnussbutter"], ["rote Peperoni", "= Peperoni, rot"], ["Hirse", "= Hirse"], ["Hirsch", "= Hirsch"],
    ["Hackfleisch", "? Rindshackfleisch"], ["Reisessig", "? Essig"], ["Peperoni", "? Peperoni, rot"],
    ["rote Zwiebeln", "? Zwiebel"], ["Basmatireis", "? Reis"], ["Spaghetti", "? Teigwaren"],
    ["Butternusskürbis", "? Kürbis"], ["Schinken", "? Hinterschinken"], ["Himbeereis", "? Rahmglace, Frucht"],
    // The source only has it cooked, with half the calories of what is bought.
    ["Couscous", null],
    // Something else, even if it is similar or shares its end.
    ["Koriander", null], ["Limette", null], ["Muskatnuss", null], ["Gänsekeule", null], ["Backpapier", null], ["Backpulver", null], ["Kohl", null], ["xyzabc", null],
  ])("%s is %s", (word, expected) => {
    expect(answer(word)).toBe(expected);
  });

  test.each([
    ["Reis", "= Reis", 352], ["gekochter Reis", "= Reis, gekocht", 117],
    ["Teigwaren", "= Teigwaren", 353], ["gekochte Teigwaren", "= Teigwaren, gekocht", 158],
    ["Linsen", "= Linsen", 313], ["gekochte Linsen", "= Linsen, gekocht", 111],
    ["Quinoa", "= Quinoa", 362], ["Poulet", "? Poulet, ganz", 168],
    // Dry or from the tin, which a recipe often leaves open.
    ["Kichererbsen", "? Kichererbsen, gekocht", 131], ["getrocknete Kichererbsen", "= Kichererbsen, getrocknet", 338],
  ])("%s is %s with %i kcal, as recipes mean what is bought", (word, expected, kcal) => {
    expect(answer(word)).toBe(expected);
    expect(data.foods.find(({ name }) => name === expected.slice(2))!.per100g.kcal).toBe(kcal);
  });

  test("tracks by amount what meals are made of", () => {
    const trackingOf = (name: string) => data.foods.find((food) => food.name === name)!.tracking;
    for (const name of ["Zwiebel", "Reis", "Pouletbrust", "Pelati"]) expect(trackingOf(name), name).toBe("amount");
    for (const name of ["Apfel", "Rosine", "Olivenöl", "Milch", "Ei", "Weisswein"]) expect(trackingOf(name), name).toBe("simple");
  });
});
