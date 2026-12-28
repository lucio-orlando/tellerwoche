import { readFile } from "node:fs/promises";
import { readSheet } from "read-excel-file/node";
import { beforeAll, describe, expect, test } from "vitest";
import type { FoodData } from "@/db/seed-foods";
import { candidatesOf, termOf } from "@/domain/food-words";
import { type Line, sumLines } from "@/domain/nutrition";
import { toGrams, type Unit } from "@/domain/units";
import { OTHER_LOCALES } from "@/i18n/locale";
import { convertFoods, type FoodNames, type Piece, print, type Translation } from "../../scripts/foods/convert";
import type { OwnFoods } from "../../scripts/foods/own-foods";
import type { Cell } from "../../scripts/foods/read-source";
import type { Decision, Decisions } from "../../scripts/foods/words";

const TITLE = "Schweizer Nährwertdatenbank – Generische Lebensmittel V 7.1 (01.07.2026)";
const HEADER = [
  "ID", "Name", "Synonyme", "Kategorie", "Dichte", "Bezugseinheit", "Energie, Kilokalorien (kcal)",
  "Herleitung des Wertes", "Fett, total (g)", "Herleitung des Wertes", "Kohlenhydrate, verfügbar (g)", "Protein (g)",
  "Nahrungsfasern (g)", "Fettsäuren, gesättigt (g)",
];
type Row = { id?: number; name?: string; synonyms?: string; category?: string; density?: Cell; base?: string; values?: Cell[]; extras?: Cell[] };

/** A sheet like the source's. The values are kcal, fat, carbs and protein, and the extras fibre and saturated fat. */
const sheet = (...foods: Row[]): Cell[][] => [
  [TITLE],
  [],
  HEADER,
  ...foods.map(({ id = 1, name = "Apfel, roh", synonyms = null, category = "Früchte/Früchte frisch", density = null,
    base = "pro 100g essbarer Anteil", values = [52, 0.3, 11.6, 0.3], extras = [2.1, 0.1] }) =>
    [id, name, synonyms, category, density, base, values[0]!, "Analyse", values[1]!, "Analyse", values[2]!, values[3]!, ...extras]),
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

describe("fibre and saturated fat", () => {
  test("are read like the other values", () => {
    expect(only({}).extras).toEqual({ fibre: 2.1, saturatedFat: 0.1 });
    expect(only({ extras: ["Sp.", "<0.1"] }).extras).toEqual({ fibre: 0, saturatedFat: 0 });
    expect(only({ base: "pro 100ml", density: 0.8, extras: [4, 2] }).extras).toEqual({ fibre: 5, saturatedFat: 2.5 });
  });

  test("may be unknown, which is not 0, and the food stays", () => {
    expect(only({ extras: ["k.A.", null] }).extras).toEqual({ fibre: null, saturatedFat: null });
  });
});

test.each([
  ["Früchte/Früchte frisch", "Apfel, roh", true],
  ["Früchte/Früchte gekocht (inkl. Konserven)", "Apfelmus", true],
  ["Gemüse/Gemüse gekocht (inkl. Konserven)", "Aubergine, gedämpft", true],
  ["Gemüse/Gemüse tiefgekühlt", "Erbse, grün, tiefgekühlt", true],
  ["Gemüse/Pilze", "Champignon, roh", true],
  ["Nüsse, Samen und Ölfrüchte", "Avocado, roh", true],
  ["Nüsse, Samen und Ölfrüchte", "Olive, schwarz, mariniert", false],
  ["Gemüse/Gemüse getrocknet", "Tomate, getrocknet", false],
  ["Gemüse/Kräuter", "Rosmarin, getrocknet", false],
  ["Früchte/Früchte getrocknet", "Banane, gedörrt", false],
  ["Früchte/Fruchtsäfte;Alkoholfreie Getränke/Frucht- und Gemüsesäfte", "Apfelsaft", false],
  ["Alkoholfreie Getränke/Frucht- und Gemüsesäfte;Gemüse/Gemüsesäfte", "Karottensaft", false],
  ["Getreideprodukte, Hülsenfrüchte und Kartoffeln/Kartoffeln und andere stärkereiche Knollen", "Kartoffel, roh", false],
])("in the category %s, %s counts as vegetables and fruit: %s", (category, name, isProduce) => {
  expect(only({ category, name }).isProduce ?? false).toBe(isProduce);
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

describe("words that follow from others", () => {
  const termsOf = (food: Row, decision = {}) =>
    convertFoods(sheet({ id: 1, ...food }), { 1: { source: food.name!, ...decision } }, []).data.foods[0]!.terms;

  test("dry goods are the same with and without the word, but suggested if somebody wants them fresh", () => {
    expect(termsOf({ name: "Reis, trocken" }, { suggest: ["Basmati"] })).toMatchObject({
      reis: "same", "reis getrocknet": "same", "reis frisch": "suggest",
      basmati: "suggest", "basmati getrocknet": "suggest", "basmati frisch": "suggest",
    });
  });

  test("dried foods are not meant by their bare name", () => {
    const { foods } = convert({ id: 1, name: "Tomate, roh" }, { id: 2, name: "Tomate, getrocknet" }).data;
    expect(foods[0]!.terms).toMatchObject({ tomate: "same" });
    expect(foods[0]!.terms).not.toHaveProperty("tomate getrocknet");
    expect(foods[0]!.terms).not.toHaveProperty("tomate frisch");
    expect(foods[1]!.terms).toMatchObject({ tomate: "search", "tomate getrocknet": "same" });
  });

  test("umlauts may be left out, and need a look where that could mean two foods", () => {
    expect(termsOf({ name: "Käse" })).toMatchObject({ käse: "same", kase: "same" });
    const { foods } = convert({ id: 1, name: "Nüsse" }, { id: 2, name: "Nusse" }).data;
    expect(foods[0]!.terms.nusse).toBe("search");
    expect(foods[1]!.terms.nusse).toBe("suggest");
  });
});

test("what is sold in cans is the same with the word for it, and so is what counts as nothing", () => {
  const rows = sheet(
    { id: 1, name: "Pelati" }, { id: 2, name: "Linse, getrocknet" }, { id: 3, name: "Wasser", values: [0, 0, 0, 0] },
    { id: 4, name: "Honig" },
  );
  const own = { spices: [{ id: -1, name: "Chili" }], varieties: [] };
  const can: Piece = { food: 1, source: "Pelati", unit: "dose", grams: 400, basis: "whole" };
  const [tomatoes, lentils, water, honey, chili] = convertFoods(
    rows, { 1: { source: "Pelati", suggest: ["Passata"] } }, [can], own, [], [{ food: 4, source: "Honig" }],
  ).data.foods;
  expect(tomatoes).toMatchObject({
    portions: [{ unit: "dose", grams: 400 }], terms: { "pelati konserve": "same", "passata konserve": "suggest" },
  });
  expect(water!.terms).toMatchObject({ "wasser konserve": "same" });
  expect(honey!.terms).toMatchObject({ "honig konserve": "same" });
  // Nobody buys a can of a spice. A can of chili is a dish.
  for (const { terms } of [lentils!, chili!]) {
    expect(Object.keys(terms).filter((term) => term.includes("konserve"))).toEqual([]);
  }
  expect(() => convertFoods(rows, {}, [], own, [], [{ food: 4, source: "Pelati" }])).toThrow('Not in the source: 4 "Pelati"');
});

test("translations are added to the other words of a food, also of our own ones", () => {
  const rows = sheet({ id: 1, name: "Zwiebel, roh" });
  const own = { spices: [{ id: -1, name: "Pfeffer", same: ["Pfefferkorn"] }], varieties: [] };
  const onion: Translation = {
    food: 1, source: "Zwiebel, roh", en: ["onion"], es: ["cebolla"], fr: ["oignon"], it: ["cipolla", "cipolle"], suggest: ["scallion"],
  };
  const translations: Translation[] = [onion, { food: -1, source: "Pfeffer", es: ["pimienta"] }];
  const [food, spice] = convertFoods(rows, { 1: { source: "Zwiebel, roh", same: ["Bölle"] } }, [], own, translations).data.foods;
  expect(food!.terms).toMatchObject({
    zwiebel: "same", bölle: "same", onion: "same", cebolla: "same", oignon: "same", cipolla: "same", cipolle: "same", scallion: "suggest",
  });
  expect(spice!.terms).toMatchObject({ pfefferkorn: "same", pimienta: "same" });
  expect(() => convertFoods(rows, {}, [], own, [{ ...onion, source: "Lauch, roh" }])).toThrow('Not in the source: 1 "Lauch, roh"');
});

describe("names in the other languages", () => {
  const rows = sheet({ id: 1, name: "Pfirsich, roh" }, { id: 2, name: "Schinken, roh" }, { id: 3, name: "Fisch, roh" });
  const peach: FoodNames = { food: 1, source: "Pfirsich, roh", en: "Peach", es: "Melocotón", fr: "Pêche", it: "Pesca" };
  const withNames = (names: FoodNames[], decisions: Decisions = {}) => convertFoods(rows, decisions, [], undefined, [], [], names).data.foods;

  test("come with the food, and find it with and without accents", () => {
    const [food, other] = withNames([peach]);
    expect(food).toMatchObject({ name: "Pfirsich", names: { en: "Peach", es: "Melocotón", fr: "Pêche", it: "Pesca" } });
    expect(food!.terms).toEqual({ pfirsich: "same", peach: "name", melocoton: "name", peche: "name", peches: "name", pesca: "name", pesche: "name" });
    expect(other).not.toHaveProperty("names");
  });

  test("never take a word away that is there already", () => {
    const ham: FoodNames = { food: 2, source: "Schinken, roh", en: "Ham", es: "Pfirsich", fr: "Jambon", it: "Prosciutto" };
    const [food, other] = withNames([peach, ham], { 1: { source: "Pfirsich, roh", suggest: ["peach"] } });
    expect(food!.terms).toMatchObject({ pfirsich: "same", peach: "suggest" });
    expect(other!.terms).toEqual({ schinken: "same", ham: "name", pfirsich: "search", jambon: "name", jambons: "name", prosciutto: "name", prosciutti: "name" });
  });

  test("in the plural never take a word away from another food", () => {
    const fish: FoodNames = { food: 3, source: "Fisch, roh", en: "Fish", es: "Pescado", fr: "Poisson", it: "Pesche" };
    expect(withNames([peach, fish]).map(({ terms }) => terms["pesche"])).toEqual(["search", undefined, "name"]);
  });

  test("never take the plural of a word that is there already", () => {
    // "Champignons" are one kind of mushroom in German, and all of them in French.
    const fish: FoodNames = { food: 3, source: "Fisch, roh", en: "Fish", es: "Pescado", fr: "Schinken", it: "Pesci" };
    const ham: FoodNames = { food: 2, source: "Schinken, roh", en: "Ham", es: "Jamón", fr: "Jambon", it: "Prosciutto" };
    const decided = { 2: { source: "Schinken, roh", same: ["jambon"] }, 3: { source: "Fisch, roh", suggest: ["pescado"] } };
    const [, own, other] = withNames([ham, { ...fish, fr: "Schinkens" }, { ...peach, es: "Pescados" }], decided);
    expect(own!.terms).toMatchObject({ schinken: "same", schinkens: "same", jambon: "same", jambons: "same" });
    expect(other!.terms).toMatchObject({ schinkens: "search", pescado: "suggest", pescados: "suggest" });
  });

  test("in the plural are only offered if the singular is", () => {
    const [food] = withNames([peach], { 1: { source: "Pfirsich, roh", search: ["pesca"] } });
    expect(food!.terms).toMatchObject({ pesca: "search", peches: "name" });
    expect(food!.terms).not.toHaveProperty("pesche");
  });

  test("only find a food while typing if they look the same for two", () => {
    const fish: FoodNames = { food: 3, source: "Fisch, roh", en: "Peach, raw", es: "Peach (roh)", fr: "Poisson", it: "Pesce" };
    expect(withNames([peach, fish]).map(({ terms }) => terms["peach"])).toEqual(["search", undefined, "search"]);
  });

  test("need the food they were made for", () => {
    expect(() => withNames([{ ...peach, source: "Pfirsich" }])).toThrow('Not in the source: 1 "Pfirsich"');
  });
});

describe("a synonym that was decided differently in another form", () => {
  const convertDecided = (synonyms: string, word: string) =>
    convertFoods(
      sheet({ id: 1, name: "Trockenware", synonyms }, { id: 2, name: "Dosenware" }),
      { 2: { source: "Dosenware", suggest: [word] } },
      [],
    );

  test.each([
    ["Borlotti-Bohnen", "Borlottibohnen"], ["Borlottibohne", "Borlottibohnen"],
    ["weisse Bohne", "weisse Bohnen"], ["weisse Bohnen", "weisse Bohne"],
  ])("%s stops the conversion if %s is a suggestion", (synonym, word) => {
    expect(() => convertDecided(synonym, word)).toThrow("Decided differently");
  });

  test("other words are no problem", () => {
    expect(() => convertDecided("rote Bohnen", "weisse Bohnen")).not.toThrow();
  });
});

describe("foods of our own", () => {
  const rows = sheet({ id: 1, name: "Dattel, getrocknet", category: "Früchte/Früchte getrocknet", values: [287, 0.5, 65, 2] });
  const dill = { id: -1, name: "Dill", same: ["Dillspitzen"] };
  const add = (own: Partial<OwnFoods>, pieces: Piece[] = []) =>
    convertFoods(rows, {}, pieces, { spices: [], varieties: [], ...own }).data.foods;

  test("spices count as nothing, whole, ground or dried", () => {
    const [, spice] = add({ spices: [dill] });
    expect(spice).toMatchObject({
      id: -1, name: "Dill", sourceName: null, section: "gewuerze_oel", tracking: "simple",
      per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, extras: { fibre: 0, saturatedFat: 0 },
      terms: { dill: "same", dillspitzen: "same", "dill getrocknet": "same", "dill gemahlen": "same" },
    });
  });

  test("varieties take over everything but the name and the weight of a piece", () => {
    const variety = { id: -2, like: 1, source: "Dattel, getrocknet", name: "Medjool-Dattel" };
    const [date, medjool] = add({ varieties: [variety] }, [{ food: -2, source: "Medjool-Dattel", unit: "stueck", grams: 20 }]);
    expect(medjool).toMatchObject({
      name: "Medjool-Dattel", section: "vorrat", tracking: "simple", per100g: date!.per100g, extras: date!.extras, portions: [{ unit: "stueck", grams: 20 }],
    });
    expect(() => add({ varieties: [{ ...variety, source: "Feige" }] })).toThrow('Not in the source: 1 "Feige"');
  });

  test("their numbers can never be those of the source", () => {
    expect(() => add({ spices: [{ ...dill, id: 5 }] })).toThrow("below 0");
    expect(() => add({ spices: [dill, { ...dill, name: "Kerbel" }] })).toThrow("twice");
  });
});

const readData = async (name: string) => JSON.parse(await readFile(`data/${name}.json`, "utf8"));

describe("the data that the app ships", () => {
  let data: FoodData;
  let refused: Set<string>;
  let known: Map<string, { name: string; certain: boolean }>;
  beforeAll(async () => {
    data = await readData("foods");
    refused = new Set(data.foods.flatMap(({ terms }) => Object.keys(terms)));
    known = new Map(
      data.foods.flatMap(({ name, terms }) =>
        Object.entries(terms)
          .filter(([, use]) => use !== "search")
          .map(([term, use]) => [term, { name, certain: use === "same" }] as const),
      ),
    );
  });
  /** The same choice as in src/server/foods.ts, without typing errors. */
  const answer = (word: string) => {
    const found = candidatesOf(word).find(({ term, whole }) => known.has(term) || (whole && refused.has(term)));
    if (found && !known.has(found.term)) return null;
    const food = found && known.get(found.term)!;
    return food ? `${found.whole && food.certain ? "=" : "?"} ${food.name}` : null;
  };

  test("is complete, plausible and has names that nobody can mix up", () => {
    expect(data.foods.filter(({ id }) => id > 0)).toHaveLength(1216);
    expect(new Set(data.foods.map(({ name }) => name)).size).toBe(data.foods.length);
    expect(new Set(data.foods.map(({ id }) => id)).size).toBe(data.foods.length);
    for (const { per100g, extras, portions, name } of data.foods) {
      const { kcal, protein, fat, carbs } = per100g;
      expect(extras.fibre ?? 0, name).toBeGreaterThanOrEqual(0);
      expect(extras.fibre ?? 0, name).toBeLessThanOrEqual(100);
      expect(extras.saturatedFat ?? 0, name).toBeLessThanOrEqual(fat + 0.2);
      expect(kcal, name).toBeLessThanOrEqual(900);
      expect(Math.min(kcal, protein, fat, carbs), name).toBeGreaterThanOrEqual(0);
      expect(protein + fat + carbs, name).toBeLessThanOrEqual(102);
      expect(new Set(portions.map(({ unit }) => unit)).size, name).toBe(portions.length);
      for (const { grams } of portions) expect(grams, name).toBeGreaterThan(0);
    }
  });

  test("knows fibre and saturated fat of almost everything, and what are vegetables and fruit", () => {
    const without = (name: "fibre" | "saturatedFat") => data.foods.filter(({ extras }) => extras[name] === null).length;
    expect(without("fibre")).toBeLessThan(5);
    expect(without("saturatedFat")).toBeLessThan(5);
    const produce = data.foods.filter(({ isProduce }) => isProduce).map(({ name }) => name);
    expect(produce.length).toBeGreaterThan(180);
    expect(produce).toEqual(expect.arrayContaining(["Zwiebel", "Spinat", "Apfel", "Avocado"]));
  });

  test("has a name for everything in each language, which nobody can mix up either", async () => {
    const names = (await readData("food-names")) as FoodNames[];
    expect(names.map(({ food }) => food)).toEqual(data.foods.map(({ id }) => id));
    for (const { food, source: _source, ...own } of names) expect(data.foods.find(({ id }) => id === food)!.names).toEqual(own);
    for (const language of OTHER_LOCALES) {
      const all = names.map((food) => food[language]);
      expect(new Set(all.map((name) => name.toLowerCase())).size).toBe(all.length);
      for (const name of all) {
        expect(name).toMatch(/^[\p{Lu}].{1,99}$/u);
        expect(name).toBe(name.trim());
        expect(termOf(name), name).not.toBe("");
      }
    }
  });

  test("says the same numbers in each language", () => {
    const numbersIn = (name: string) => (name.match(/\d+(?:[.,]\d+)?/g) ?? []).map((number) => number.replace(",", "."));
    for (const { name, names } of data.foods) {
      for (const language of OTHER_LOCALES) expect(numbersIn(names![language]), name).toEqual(numbersIn(name));
    }
  });

  test("gives each word to one food at most", () => {
    const words = data.foods.flatMap(({ terms }) => Object.entries(terms).filter(([, use]) => use !== "search"));
    expect(new Set(words.map(([word]) => word)).size).toBe(words.length);
  });

  test("holds everything decided by hand, so that nobody forgets to build it again", async () => {
    const [words, pieces, own, translations, noLiquid] = await Promise.all(
      ["food-words", "portions", "own-foods", "translations", "no-liquid"].map(readData),
    );
    const foods = new Map(data.foods.map((food) => [food.id, food]));
    const uses = { same: "same", suggest: "suggest", search: "search" } as const;
    const decisions = [
      ...Object.entries(words as Decisions).map(([id, decision]) => ({ ...decision, id: Number(id) })),
      ...[...(own as OwnFoods).spices, ...(own as OwnFoods).varieties],
    ];
    for (const { id, name, section, ...decision } of decisions as (Decision & { id: number })[]) {
      const food = foods.get(id)!;
      if (id > 0) expect(food.sourceName).toBe(decision.source);
      if (name) expect(food.name).toBe(name);
      if (section) expect(food.section, food.name).toBe(section);
      for (const [list, use] of Object.entries(uses)) {
        for (const word of decision[list as keyof typeof uses] ?? []) {
          expect(food.terms[termOf(word)], `${word} for ${food.name}`).toBe(use);
        }
      }
    }
    for (const { food, suggest = [], ...own } of translations as Translation[]) {
      for (const word of OTHER_LOCALES.flatMap((locale) => own[locale] ?? [])) expect(foods.get(food)!.terms[termOf(word)], word).toBe("same");
      for (const word of suggest) expect(foods.get(food)!.terms[termOf(word)], word).toBe("suggest");
    }
    for (const { food, unit, grams, basis } of pieces as Piece[]) {
      expect(foods.get(food)!.portions).toContainEqual({ unit, grams });
      // Without it, the app would not know what the weight on a can means.
      if (unit === "dose") expect(basis, foods.get(food)!.name).toMatch(/^(?:whole|drained)$/);
    }
    for (const { food, source } of noLiquid as { food: number; source: string }[]) {
      expect(foods.get(food)).toMatchObject({ sourceName: source });
      expect(Object.keys(foods.get(food)!.terms).some((term) => term.split(" ").includes("konserve")), source).toBe(true);
    }
  });

  test("adds only spices without energy and varieties with the values of the source", async () => {
    const own = data.foods.filter(({ id }) => id < 0);
    const varieties = own.filter(({ section }) => section !== "gewuerze_oel");
    expect(varieties.map(({ name, sourceName }) => [name, sourceName])).toEqual([
      ["Medjool-Dattel", "Dattel, getrocknet"], ["Couscous", "Hartweizengriess, trocken"],
      ["Bulgur", "Weizen (Weichweizen), ganzes Korn"], ["Tahini", "Sesamsamen, geschält"], ["Mineralwasser", "Trinkwasser (Mittelwert Schweiz)"],
    ]);
    for (const food of varieties) {
      expect(food.per100g, food.name).toEqual(data.foods.find(({ id, sourceName }) => id > 0 && sourceName === food.sourceName)!.per100g);
    }
    for (const food of own.filter((one) => !varieties.includes(one))) {
      expect(food, food.name).toMatchObject({
        sourceName: null, tracking: "simple", per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 },
      });
    }
  });

  test("only water comes from the tap", () => {
    expect(data.foods.filter(({ isTapWater }) => isTapWater).map(({ name }) => name)).toEqual(["Wasser"]);
  });

  test("never takes a dish or a sauce for the spice in its name, as that counts as nothing", () => {
    const spices = data.foods.filter(({ id, sourceName }) => id < 0 && sourceName === null).map(({ name }) => name.split(",")[0]!);
    for (const spice of [...spices, "Curry", "Kräuter", "Vanille", "Muskat"]) {
      for (const dish of ["Sauce", "Sosse", "Suppe", "Dressing", "Dip", "Marinade", "Paste", "Risotto", "Eintopf", "Curry"]) {
        for (const name of [`${spice}-${dish}`, `${spice} ${dish}`, `${spice}${dish.toLowerCase()}`]) {
          expect(answer(name) ?? "", name).not.toContain(spice);
        }
      }
    }
  });

  test("adds nothing for a spice in any unit, and still misses other foods without a weight", () => {
    const line = (word: string, unit: Unit | null, amount: number | null = 2): Line => {
      const food = data.foods.find(({ name }) => name === answer(word)!.slice(2))!;
      const quantity = amount === null ? null : { min: amount, max: amount };
      return { status: "ok", grams: toGrams(quantity, unit, food.portions), per100g: food.per100g };
    };
    const spices = [
      line("Oregano", "tl"), line("Currypulver", "el"), line("Lorbeerblätter", "stueck"), line("Nelken", null),
      line("Dill", "bund"), line("Backpulver", "packung"), line("Pfeffer", null, null), line("Pfeffer", "prise"),
      line("Muskatnuss", "g"), line("Salz", null, null), line("Wasser", "dose"),
    ];
    for (const spice of spices) expect(sumLines([spice])).toEqual({ macros: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, missing: 0 });
    const recipe = sumLines([...spices, line("Zwiebeln", null), line("Reis", "g", 100), line("Reis", "bund")]);
    expect(recipe.missing).toBe(1);
    expect(recipe.macros.kcal).toBeCloseTo(2 * 39 + 352);
  });

  test("asks for the weight of celery, which can be a stick or the whole head", () => {
    const { portions } = data.foods.find(({ name }) => name === "Stangensellerie")!;
    expect(toGrams({ min: 1, max: 1 }, null, portions)).toBeNull();
    expect(toGrams({ min: 200, max: 200 }, "g", portions)).toBe(200);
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
    // Dried is another food than fresh, however it is written.
    ["trockene Tomaten", "= Tomate, getrocknet"], ["Feigen, trocken", "= Feige, getrocknet"],
    ["trockene Aprikosen", "= Aprikose, getrocknet"], ["trockene Pflaumen", "= Pflaume, getrocknet"],
    ["trockene Mango", "= Mango, getrocknet"], ["trockener Rosmarin", "= Rosmarin, getrocknet"],
    ["trockene Steinpilze", "? Steinpilz"], ["Hefe, trocken", "? Bierhefe, getrocknet"], ["trockenes Brot", "? Brot"],
    ["Kichererbsen, trocken", "= Kichererbsen, getrocknet"], ["Erbsen, getrocknet", "= Erbse, reif, getrocknet"], ["Kidneybohnen, trocken", "= Bohnen, getrocknet"],
    ["Reis, trocken", "= Reis"], ["trockene Teigwaren", "= Teigwaren"], ["Quinoa, trocken", "= Quinoa"],
    ["rote Linsen, trocken", "= Rote Linsen"], ["Spaghetti, trocken", "? Teigwaren"],
    ["trockener Weisswein", "= Weisswein"], ["trockener Rotwein", "= Rotwein"],
    // Fresh is another food where only the dried or preserved one is known.
    ["frische Eiernudeln", "? Eierteigwaren"], ["frische Datteln", "? Dattel"], ["frische Vollkornpasta", "? Vollkornteigwaren"],
    ["frische Sardellenfilets", "? Sardellen in Öl"], ["frische Tomaten", "= Tomate"], ["frischer Rosmarin", "= Rosmarin"],
    // Dry or from the tin, in every spelling.
    ["Borlotti-Bohnen", "? Bohnen, gekocht"], ["Borlottibohnen", "? Bohnen, gekocht"], ["Borlottibohne", "? Bohnen, gekocht"],
    ["weisse Bohne", "? Bohnen, gekocht"], ["weisse Bohnen", "? Bohnen, gekocht"], ["rote Bohne", "? Bohnen, gekocht"],
    ["rote Bohnen", "? Bohnen, gekocht"], ["schwarze Bohnen", "? Bohnen, gekocht"], ["schwarze Bohne", "? Bohnen, gekocht"],
    ["Bäckerhefe", "= Hefe"], ["Bierhefe", "? Bierhefe, getrocknet"], ["Hefe", "= Hefe"],
    // The source has the liquid, a spoon of it in a recipe is powder.
    ["Gemüsebouillon", "? Gemüsebouillon, zubereitet"], ["Hühnerbouillon", "? Hühnerbouillon, zubereitet"],
    // Without umlauts, as on other keyboards.
    ["Rueebli", "= Karotte"], ["Ruebli", "= Karotte"], ["Rubli", "= Karotte"], ["Nuesslisalat", "= Nüsslisalat"],
    ["Kaese", "? Hart- und Halbhartkäse"], ["Oel", "? Rapsöl"], ["Olivenoel", "= Olivenöl"], ["gruene Bohnen", "= Bohne, grün"],
    ["Aepfel", "= Apfel"], ["Suesskartoffeln", "= Süsskartoffel"],
    ["Bölle", "= Zwiebel"], ["Nori", "= Alge, Nori, getrocknet"], ["Noriblätter", "= Alge, Nori, getrocknet"],
    ["Müesli", "? Müeslimischung, Getreideflocken mit Früchten und Nüssen, ungesüsst"], ["Cranberries", "? Preiselbeere"],
    ["Radicchio", "= Cicorino rot"], ["Nutella", "= Haselnuss-Schokolade-Brotaufstrich"],
    ["Coca-Cola", "= Colagetränk, gezuckert"], ["Zopf", "= Butterzopf"], ["Cidre", "? Apfelwein, 4 vol%"],
    ["Ovomaltine", "= Malzgetränk mit Kakao, mit Vitaminen und Mineralien angereichert, Pulver"],
    ["Barbecuesauce", "= Barbecue Grillsauce"], ["Barbecue-Sauce", "= Barbecue Grillsauce"],
    ["Weggli", "? Butterweggli"], ["Brötchen", "? Semmeli"], ["Limette", "? Zitrone"],
    ["veganes Hack", "= Gehacktes, vegan aus Soja-oder Erbsenprotein"], ["Mandelmus", "? Mandel"], ["Cannelloni", "? Teigwaren"],
    // English and Spanish, where one word means one food. All else needs a look.
    ["garlic", "= Knoblauch"], ["onions", "= Zwiebel"], ["flour", "= Mehl"], ["butter", "= Butter"], ["milk", "= Milch"],
    ["eggs", "= Ei"], ["egg whites", "= Eiweiss"], ["potatoes", "= Kartoffel"], ["olive oil", "= Olivenöl"],
    ["bay leaves", "= Lorbeerblatt"], ["ground black pepper", "= Pfeffer"], ["lentils", "= Linsen"],
    ["ajo", "= Knoblauch"], ["cebollas", "= Zwiebel"], ["harina", "= Mehl"], ["huevos", "= Ei"], ["azúcar", "= Zucker"],
    ["azucar", "= Zucker"], ["aceite de oliva", "= Olivenöl"], ["pechugas de pollo", "= Pouletbrust"], ["pan rallado", "= Paniermehl"],
    ["cream", "? Vollrahm"], ["peppers", "? Peperoni, rot"], ["pepper", "? Pfeffer"], ["cheese", "? Hart- und Halbhartkäse"],
    ["chickpeas", "? Kichererbsen, gekocht"], ["yeast", "? Hefe"], ["nata", "? Vollrahm"], ["limón", "? Zitrone"],
    ["almond milk", "? Mandelmilch"], ["garlic powder", "? Knoblauchpulver"], ["rice vinegar", "? Essig"],
    ["Amaretto", null], ["Meerrettich", null], ["Bambussprossen", null],
    // What comes from the tap is another food than what is bought.
    ["Wasser", "= Wasser"], ["heisses Wasser", "= Wasser"], ["Mineralwasser", "= Mineralwasser"], ["sparkling water", "= Mineralwasser"], ["agua con gas", "= Mineralwasser"],
    // The source only has them cooked or in a dish, with half the calories of what is bought.
    ["Couscous", "= Couscous"], ["trockener Couscous", "= Couscous"], ["gekochter Couscous", "= Couscous-Körner, gekocht"], ["Vollkorncouscous", "? Couscous"],
    ["Bulgur", "= Bulgur"], ["bulgur wheat", "= Bulgur"], ["cuscús", "= Couscous"], ["Taboulé", "? Taboulé, zubereitet (mit Bulgur)"],
    ["Tahini", "= Tahini"], ["Tahin", "= Tahini"], ["Sesampaste", "= Tahini"], ["Sesam", "= Sesam"], ["tahín", "= Tahini"],
    // Spices that the source does not have.
    ["Pfeffer", "= Pfeffer"], ["frisch gemahlener schwarzer Pfeffer", "= Pfeffer"], ["Salz und Pfeffer", "? Pfeffer"],
    ["Chiliflocken", "= Chili"], ["Peperoncini", "? Chili"], ["Curry", "= Currypulver"], ["Kreuzkümmel", "= Kreuzkümmel"],
    ["Kümmel", "= Kümmel"], ["gemahlener Koriander", "= Koriander, gemahlen"], ["Koriander", "? Koriander, gemahlen"],
    ["Muskatnuss", "= Muskatnuss"], ["Oregano", "= Oregano"], ["getrockneter Oregano", "= Oregano"], ["Majoran", "= Majoran"],
    ["Dill", "= Dill"], ["Lorbeerblätter", "= Lorbeerblatt"], ["Nelken", "= Gewürznelke"], ["Kurkuma", "= Kurkuma"],
    ["Backpulver", "= Backpulver"], ["Natron", "= Natron"], ["trockener Thymian", "= Thymian, getrocknet"],
    ["Thymian", "= Thymian"], ["Paprikapulver", "= Paprikapulver"], ["Zimt", "= Zimt"], ["Ingwer", "= Ingwer"],
    // Something else, even if it is similar or shares its end.
    ["Kohl", "? Kohlgemüse"], ["Kraut", "? Weisskohl"], ["Kraut, gehackt", "? Weisskohl"], ["Weisskraut", "= Weisskohl"],
    ["Kräuter", "? Getrocknete Kräuter"], ["Kräuter, gehackt", "? Getrocknete Kräuter"],
    // Dishes and sauces with the name of a spice, which would count as nothing.
    ["Pouletcurry", null], ["Gemüsecurry", null], ["Thai-Curry", null], ["rotes Curry", null], ["Curry-Sauce", null],
    ["Curry Sauce", null], ["Currysauce", null], ["Dillsauce", null], ["Dill-Sauce", null], ["Chilisauce", null],
    ["Sweet-Chili-Sauce", null], ["Pfeffersauce", null], ["Pfeffer-Sauce", null], ["Kräuter-Dip", null],
    ["Linsen-Chili", null], ["Chili sin Carne", null], ["Reh-Pfeffer", null], ["Gämspfeffer", null],
    // Still spices, or something whose main part is known.
    ["Zitronenpfeffer", "? Pfeffer"], ["Rosa Pfeffer", "? Pfeffer"], ["Thai-Chili", "? Chili"], ["Chilli", "= Chili"],
    ["Madras-Curry", "= Currypulver"], ["Curry, mild", "? Currypulver"], ["mildes Curry", "? Currypulver"],
    ["Salz und Curry", "? Currypulver"], ["etwas Curry", "? Currypulver"], ["Dill für die Sauce", "? Dill"],
    ["Butter für die Pfanne", "? Butter"], ["Kräuter-Butter", "? Butter"], ["Tomaten-Sauce", "? Tomatensauce"],
    ["Poulet an Currysauce", "? Poulet, ganz"], ["Chili con Carne", "? Chili con carne, zubereitet"],
    ["getrocknete Medjool-Datteln", "= Medjool-Dattel"], ["Hirschpfeffer", null], ["Currypaste", null], ["Gänsekeule", null], ["Backpapier", null], ["xyzabc", null],
  ])("%s is %s", (word, expected) => {
    expect(answer(word)).toBe(expected);
  });

  test.each([
    ["Reis", "= Reis", 352], ["gekochter Reis", "= Reis, gekocht", 117],
    ["Teigwaren", "= Teigwaren", 353], ["gekochte Teigwaren", "= Teigwaren, gekocht", 158],
    ["Linsen", "= Linsen", 313], ["gekochte Linsen", "= Linsen, gekocht", 111],
    ["Couscous", "= Couscous", 347], ["gekochter Couscous", "= Couscous-Körner, gekocht", 158], ["Bulgur", "= Bulgur", 327], ["Tahini", "= Tahini", 660],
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
