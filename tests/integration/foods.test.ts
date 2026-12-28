import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ZodError } from "zod";
import foods from "../../data/foods.json";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { food, foodPortion, foodTerm } from "@/db/schema/foods";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import { toGrams } from "@/domain/units";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import {
  confirmFoodName,
  createFood,
  getFoods,
  getPortions,
  matchFood,
  savePortion,
  searchFoods,
  updateFoodPrefs,
} from "@/server/foods";
import { setTracking } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";

const data = foods as FoodData;
const NOBODY = "00000000-0000-4000-8000-000000000000";
const BAR = { kcal: 380, protein: 33, fat: 12, carbs: 35 };

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
  await seedFoods(data);
});
afterAll(() => database.stop());
beforeEach(async () => {
  // Takes everything along that belongs to a household, and leaves the shared foods.
  await db.delete(household);
  [home, neighbours] = [await memberOfNewHousehold(), await memberOfNewHousehold()];
});

/** The functions for foods look at nothing but the household. */
async function memberOfNewHousehold(): Promise<MemberCtx> {
  const [added] = await db.insert(household).values({ name: "Zuhause" }).returning();
  return { userId: NOBODY, personId: NOBODY, sessionId: NOBODY, role: "member", locale: null, language: "de-CH", householdId: added!.id };
}

async function idOf(name: string) {
  const [found] = await db.select({ id: food.id }).from(food).where(and(eq(food.name, name), isNull(food.householdId)));
  return found!.id;
}
const nameOf = async (id: string) => (await db.select({ name: food.name }).from(food).where(eq(food.id, id)))[0]!.name;
async function answer(ctx: MemberCtx, name: string) {
  const match = await matchFood(ctx, name);
  return match && [await nameOf(match.foodId), match.confidence];
}
const namesOf = async (ctx: MemberCtx, query: string, limit?: number) =>
  (await searchFoods(ctx, query, limit)).map(({ name }) => name);

describe("matching", () => {
  test.each([
    ["Zwiebeln", "Zwiebel", "exact"],
    ["Pouletbrust", "Pouletbrust", "exact"],
    ["grüne Bohnen", "Bohne, grün", "exact"],
    ["Hackfleisch", "Rindshackfleisch", "fuzzy"],
    ["Reisessig", "Essig", "fuzzy"],
    ["gehackte Zwiebeln", "Zwiebel", "fuzzy"],
    ["Zuchetti", "Zucchetti", "fuzzy"],
    ["Mozarella", "Mozzarella", "fuzzy"],
    ["Rosmarien", "Rosmarin", "fuzzy"],
    ["Rueebli", "Karotte", "exact"],
    ["trockene Tomaten", "Tomate, getrocknet", "exact"],
    ["trockene Steinpilze", "Steinpilz", "fuzzy"],
    ["Borlotti-Bohnen", "Bohnen, gekocht", "fuzzy"],
    ["Spätzli", "Spätzli", "exact"],
    // We only have the cooked ones.
    ["Spätzli, ungekocht", "Spätzli", "fuzzy"],
    ["ungekochter Reis", "Reis", "exact"],
    ["Pfeffer", "Pfeffer", "exact"],
    ["Kraut, gehackt", "Weisskohl", "fuzzy"],
    ["Bolognesesauce", "Bolognaisesauce", "fuzzy"],
    ["milder Curry", "Currypulver", "fuzzy"],
    ["scharfer Curry", "Currypulver", "fuzzy"],
    ["scharfe Chili", "Chili", "fuzzy"],
    ["Salz, Pfeffer, Curry", "Currypulver", "fuzzy"],
    ["Salz & Curry", "Currypulver", "fuzzy"],
    ["Salz/Curry", "Currypulver", "fuzzy"],
    ["Gurken mit Dill", "Gurke", "fuzzy"],
    ["Mandeln (ohne Salz)", "Mandel", "fuzzy"],
    ["butter without salt", "Butter", "fuzzy"],
    ["cucumber with dill", "Gurke", "fuzzy"],
    ["mantequilla sin sal", "Butter", "fuzzy"],
    ["arroz con curry", "Reis", "fuzzy"],
    ["Joghurt mit gezuckerten Erdbeeren", "Joghurt", "fuzzy"],
    ["Erdnuss, geröstet, ohne Salz", "Erdnuss, geröstet, ohne Salz", "exact"],
    ["Lyoner Wurst", "Lyoner", "exact"],
    ["Lyonerwurst", "Lyoner", "exact"],
    ["Sesam-Paste", "Tahini", "fuzzy"],
    ["Erdnuss-Creme", "Erdnussbutter", "fuzzy"],
  ])("%s is %s, %s", async (name, expected, confidence) => {
    expect(await answer(home, name)).toEqual([expected, confidence]);
  });

  test.each(["xyzabc", "", "  ", "%", "_", "Backpapier", "Amaretto", "Meerrettich",
    "Pouletcurry", "scharfes Pouletcurry", "Pouletcurry mit Reis", "Thai-Curry", "Mango-Curry", "rotes Curry", "Curry-Sauce", "Dillsauce", "Chilisauce", "Pfeffersauce", "Kräutersauce", "Koriandersuppe",
  ])("%j matches nothing", async (name) => {
    expect(await matchFood(home, name)).toBeNull();
  });

  test("a confirmed name beats an exact one, in any spelling of the same words", async () => {
    const [halfCream, cream] = [await idOf("Halbrahm"), await idOf("Vollrahm")];
    expect(await matchFood(home, "Rahm")).toEqual({ foodId: cream, confidence: "exact" });
    await confirmFoodName(home, "Rahm", halfCream);
    for (const wording of ["Rahm", " rahm ", "RAHM,"]) {
      expect(await matchFood(home, wording)).toEqual({ foodId: halfCream, confidence: "confirmed" });
    }
    expect(await matchFood(home, "Vollrahm")).toEqual({ foodId: cream, confidence: "exact" });
    // The last decision counts.
    await confirmFoodName(home, "rahm", cream);
    expect(await matchFood(home, "Rahm")).toEqual({ foodId: cream, confidence: "confirmed" });
  });

  test("a confirmed name is remembered as a whole, however long", async () => {
    const long = "Tomaten geschält gewürfelt in der Dose mit wenig Salz und";
    await confirmFoodName(home, `${long} Basilikum`, await idOf("Pelati"));
    expect(await matchFood(home, `${long} Basilikum`)).toMatchObject({ confidence: "confirmed" });
    expect((await matchFood(home, `${long} Oregano`))?.confidence).not.toBe("confirmed");
    // Of a name that is cut off, nobody knows whether it is the same.
    const longest = "x".repeat(200);
    await confirmFoodName(home, longest, await idOf("Pelati"));
    expect(await matchFood(home, longest)).toMatchObject({ confidence: "confirmed" });
    expect(await matchFood(home, `${longest}y`)).toBeNull();
  });

  test("the household's own foods come before the shared ones", async () => {
    const own = await createFood(home, { name: "Butter", section: "milch_eier", per100g: BAR });
    expect(await matchFood(home, "Butter")).toEqual({ foodId: own, confidence: "exact" });
    expect(await matchFood(neighbours, "Butter")).toEqual({ foodId: await idOf("Butter"), confidence: "exact" });
  });

  test("two own foods with one name are not certain", async () => {
    for (let count = 0; count < 2; count++) await createFood(home, { name: "Riegel", section: "snacks", per100g: BAR });
    expect(await matchFood(home, "Riegel")).toMatchObject({ confidence: "fuzzy" });
  });

  test("a food is also found by the name that the household gave it", async () => {
    await updateFoodPrefs(home, await idOf("Kartoffel"), { displayName: "Gummeli" });
    expect(await answer(home, "Gummeli")).toEqual(["Kartoffel", "exact"]);
    expect(await answer(home, "Kartoffeln")).toEqual(["Kartoffel", "exact"]);
    await updateFoodPrefs(home, await idOf("Kartoffel"), { displayName: "Bodebire" });
    expect(await matchFood(home, "Gummeli")).toBeNull();
    expect(await matchFood(neighbours, "Bodebire")).toBeNull();
  });

  test("a renamed shared food does not make its shared name more certain than it is", async () => {
    const corn = await idOf("Mais");
    const before = await matchFood(neighbours, "Mais");
    expect(before?.confidence).toBe("fuzzy");
    await updateFoodPrefs(neighbours, corn, { displayName: "Maiskolben" });
    expect(await matchFood(neighbours, "Maiskolben")).toEqual({ foodId: corn, confidence: "exact" });
    expect(await matchFood(neighbours, "Mais")).toEqual(before);
  });

  test("an own food keeps its first name when it is renamed", async () => {
    const own = await createFood(home, { name: "Müesliriegel", section: "snacks", per100g: BAR });
    await updateFoodPrefs(home, own, { displayName: "Pausenriegel" });
    await updateFoodPrefs(home, own, { displayName: "Znüniriegel" });
    for (const name of ["Müesliriegel", "Mueesliriegel", "Znüniriegel", "Znuniriegel"]) {
      expect(await matchFood(home, name), name).toEqual({ foodId: own, confidence: "exact" });
    }
    expect((await matchFood(home, "Pausenriegel"))?.confidence).not.toBe("exact");
    // Even if the new name is the old one.
    await updateFoodPrefs(home, own, { displayName: "Müesliriegel" });
    expect(await matchFood(home, "Müesliriegel")).toEqual({ foodId: own, confidence: "exact" });
  });

  test("names of another household never match", async () => {
    await createFood(neighbours, { name: "Zaubertrank", section: "getraenke", per100g: BAR });
    await confirmFoodName(neighbours, "Geheimzutat", await idOf("Zimt"));
    for (const name of ["Zaubertrank", "Zaubertränk", "Geheimzutat"]) expect(await matchFood(home, name)).toBeNull();
  });
});

describe("searching", () => {
  test("shows the plainest food first and reads what is only half typed", async () => {
    expect((await namesOf(home, "zwie"))[0]).toBe("Zwiebel");
    expect((await namesOf(home, "Reis"))[0]).toBe("Reis");
    expect((await namesOf(home, "poulet br"))[0]).toMatch(/^Poulet/);
    expect(await namesOf(home, "rüeb")).toContain("Karotte");
    expect(await namesOf(home, "zuchetti")).toContain("Zucchetti");
    expect((await namesOf(home, "Ei"))[0]).toBe("Ei");
    expect(await namesOf(home, "grüne erb")).toContain("Erbse, grün");
    expect(await namesOf(home, "roh")).toContain("Rohschinken");
  });

  test("reads short ends of words and keyboards without umlauts", async () => {
    for (const query of ["öl", "oel"]) {
      expect(await namesOf(home, query, 50), query).toEqual(expect.arrayContaining(["Olivenöl", "Sonnenblumenöl", "Rapsöl"]));
    }
    expect(await namesOf(home, "rueeb")).toContain("Karotte");
    expect(await namesOf(home, "kaes", 50)).toContain("Hart- und Halbhartkäse");
    expect(await namesOf(home, "gruene erb")).toContain("Erbse, grün");
    expect(await namesOf(home, "trocken", 50)).toContain("Trockenfleisch");
    expect((await namesOf(home, "tomaten trocken"))[0]).toBe("Tomate, getrocknet");
    expect(await namesOf(home, "couscous")).toEqual(expect.arrayContaining(["Couscous", "Couscous-Körner, gekocht"]));
    expect(await namesOf(home, "bulgur")).toEqual(expect.arrayContaining(["Bulgur", "Taboulé, zubereitet (mit Bulgur)"]));
  });

  test("gives each food once and no more than asked for", async () => {
    const names = await namesOf(home, "milch", 50);
    expect(new Set(names).size).toBe(names.length);
    expect(await namesOf(home, "milch", 3)).toEqual(names.slice(0, 3));
    expect((await namesOf(home, "e")).length).toBe(20);
    await expect(searchFoods(home, "milch", 0)).rejects.toThrow(ZodError);
    await expect(searchFoods(home, "milch", 1000)).rejects.toThrow(ZodError);
  });

  test.each([["flour", "Mehl"], ["onion", "Zwiebel"], ["harina", "Mehl"], ["ceboll", "Zwiebel"], ["cheese", "Hart- und Halbhartkäse"]])(
    "%s finds %s, although the foods have German names",
    async (query, name) => expect((await searchFoods(home, query))[0]!.name).toBe(name),
  );

  test("signs of search patterns find nothing by themselves", async () => {
    for (const query of ["", " ", "%", "_", "%%%", "\\"]) expect(await searchFoods(home, query)).toEqual([]);
  });

  test("shows a food as the household has set it up", async () => {
    const id = await idOf("Apfel");
    const shared = { id, name: "Apfel", section: "gemuese_fruechte", tracking: "simple", regular: false };
    expect((await searchFoods(home, "Apfel"))[0]).toEqual({
      ...shared,
      storedName: "Apfel",
      sourceName: "Apfel, roh",
      per100g: { kcal: 52, protein: 0.3, fat: 0.3, carbs: 11.6 },
      extras: { fibre: expect.any(Number), saturatedFat: expect.any(Number) },
      isProduce: true,
      ownedByHousehold: false,
    });
    await updateFoodPrefs(home, id, { displayName: "Pausenapfel", section: "snacks", regular: true });
    await setTracking(home, id, "amount");
    const changed = { id, name: "Pausenapfel", section: "snacks", tracking: "amount", regular: true };
    expect((await searchFoods(home, "Pausen"))[0]).toMatchObject(changed);
    expect((await searchFoods(home, "Apfel")).find((view) => view.id === id)).toMatchObject(changed);
    expect((await searchFoods(neighbours, "Apfel"))[0]).toMatchObject(shared);
  });

  test("own foods are found by their household only", async () => {
    const id = await createFood(home, { name: " Eiweissriegel Vanille ", section: "snacks", per100g: BAR });
    expect((await searchFoods(home, "eiweissr"))[0]).toEqual({
      id, name: "Eiweissriegel Vanille", storedName: "Eiweissriegel Vanille", sourceName: null, section: "snacks", tracking: "simple", regular: false, per100g: BAR, ownedByHousehold: true,
      extras: { fibre: null, saturatedFat: null }, isProduce: false,
    });
    expect((await searchFoods(neighbours, "eiweissriegel vanille")).some((view) => view.id === id)).toBe(false);
  });
});

describe("fibre and saturated fat of an own food", () => {
  const BREAD = { name: "Brot", section: "brot", per100g: BAR } as const;
  const viewOf = async (id: string) => (await getFoods(home, [id])).get(id)!;

  test("are kept if somebody knows them, and one of them alone as well", async () => {
    const both = await createFood(home, { ...BREAD, extras: { fibre: 6.5, saturatedFat: 0 } });
    expect((await viewOf(both)).extras).toEqual({ fibre: 6.5, saturatedFat: 0 });
    const one = await createFood(home, { ...BREAD, extras: { fibre: 6.5, saturatedFat: null } });
    expect((await viewOf(one)).extras).toEqual({ fibre: 6.5, saturatedFat: null });
  });

  test("are refused if they cannot be true", async () => {
    for (const wrong of [{ fibre: 101 }, { fibre: -1 }, { fibre: Number.NaN }, { saturatedFat: BAR.fat + 0.1 }]) {
      const [name] = Object.keys(wrong);
      const refused = createFood(home, { ...BREAD, extras: { fibre: null, saturatedFat: null, ...wrong } });
      await expect(refused).rejects.toMatchObject({ issues: [{ path: ["extras", name] }] });
    }
  });
});

test("an own food is a vegetable or fruit if somebody says so, or by its section", async () => {
  const isProduce = async (id: string) => (await getFoods(home, [id])).get(id)!.isProduce;
  const frozen = { name: "Spinat, tiefgekühlt", section: "tiefkuehl", per100g: BAR } as const;
  for (const answer of [true, false, null]) expect(await isProduce(await createFood(home, { ...frozen, isProduce: answer }))).toBe(answer);
  const fresh = { name: "Vom Hof", section: "gemuese_fruechte", per100g: BAR } as const;
  expect(await isProduce(await createFood(home, { ...fresh, isProduce: false }))).toBe(false);
  const id = await createFood(home, fresh);
  expect(await isProduce(id)).toBe(true);
  // The section that the household has chosen for its list counts. In some of them, there is a bit of everything.
  for (const [section, expected] of [["vorrat", null], ["tiefkuehl", null], ["sonstiges", null], ["milch_eier", false], ["gemuese_fruechte", true]] as const) {
    await updateFoodPrefs(home, id, { section });
    expect(await isProduce(id), section).toBe(expected);
  }
  // A shared one stays what it is, wherever somebody puts it on the list.
  const rice = await idOf("Reis");
  await updateFoodPrefs(home, rice, { section: "gemuese_fruechte" });
  expect(await isProduce(rice)).toBe(false);
});

describe("an own food that is sent again after a lost answer", () => {
  const RIEGEL = { name: "Riegel", section: "snacks", per100g: BAR } as const;
  test("is there once, also at the same moment", async () => {
    const newId = crypto.randomUUID();
    const add = () => createFood(home, { ...RIEGEL, newId });
    expect(await Promise.all([add(), add()])).toEqual([newId, newId]);
    expect(await add()).toBe(newId);
    expect((await searchFoods(home, "Riegel")).filter(({ ownedByHousehold }) => ownedByHousehold)).toHaveLength(1);
  });

  test("is refused with an ID that is a shared food or none at all", async () => {
    await expect(createFood(home, { ...RIEGEL, newId: await idOf("Zwiebel") })).rejects.toThrow(NotFoundError);
    await expect(createFood(home, { ...RIEGEL, newId: "" })).rejects.toThrow(ZodError);
  });
});

describe("text from outside", () => {
  const odd = [
    "a".repeat(100_000), "Zwiebel ".repeat(20_000), "%_".repeat(50_000), "(((((".repeat(20_000), "ﷺ".repeat(20_000),
    "öl".repeat(100), "\u0000Zwiebel\u0000", "'; drop table food; --", "🧅🧅🧅", "\ud800",
  ];
  test("is answered quickly, whatever it is", async () => {
    for (const text of odd) {
      const started = performance.now();
      await matchFood(home, text);
      await searchFoods(home, text);
      expect(performance.now() - started, text.slice(0, 20)).toBeLessThan(500);
    }
    expect(await answer(home, "\u0000Zwiebel\u0000")).toEqual(["Zwiebel", "exact"]);
  });

  test("is refused as a name to remember if it is empty or too long", async () => {
    const id = await idOf("Zwiebel");
    for (const wording of ["", "!?", "x".repeat(201)]) {
      await expect(confirmFoodName(home, wording, id)).rejects.toThrow(ZodError);
    }
  });

  test("own foods need a name and possible values", async () => {
    const valid = { name: "Riegel", section: "snacks" as const, per100g: BAR };
    for (const name of ["", "!?", "x".repeat(101)]) await expect(createFood(home, { ...valid, name })).rejects.toThrow(ZodError);
    for (const wrong of [{ kcal: -1 }, { kcal: 901 }, { protein: 101 }, { fat: Number.NaN }, { carbs: Infinity }]) {
      await expect(createFood(home, { ...valid, per100g: { ...BAR, ...wrong } })).rejects.toThrow(ZodError);
    }
    await expect(createFood(home, { ...valid, section: "keller" as "snacks" })).rejects.toThrow(ZodError);
    const heavy = createFood(home, { ...valid, per100g: { kcal: 400, protein: 40, fat: 30, carbs: 30.1 } });
    await expect(heavy).rejects.toMatchObject({ issues: [{ path: ["per100g"] }] });
    // Each of them is possible, and together they are 100 g but for the floating point.
    await createFood(home, { ...valid, per100g: { kcal: 400, protein: 33.3, fat: 0.1, carbs: 66.6 } });
  });
});

describe("portions", () => {
  test("shared weights turn recipe amounts into grams", async () => {
    const grams = async (name: string, amount: number, unit: Parameters<typeof toGrams>[1]) =>
      toGrams({ min: amount, max: amount }, unit, await getPortions(home, await idOf(name)));
    expect(await grams("Zwiebel", 2, null)).toBe(200);
    expect(await grams("Knoblauch", 2, "zehe")).toBe(8);
    expect(await grams("Ei", 3, "stueck")).toBe(165);
    expect(await grams("Olivenöl", 2, "el")).toBeCloseTo(27.6);
    expect(await grams("Mehl", 1, "dl")).toBeCloseTo(60);
    expect(await grams("Zwiebel", 1, "bund")).toBeNull();
  });

  test("the household's own weight replaces the shared one, for this household", async () => {
    const id = await idOf("Zwiebel");
    await savePortion(home, id, "stueck", 80);
    await savePortion(home, id, "stueck", 90);
    await savePortion(home, id, "bund", 150);
    const own = await getPortions(home, id);
    expect(own).toHaveLength(2);
    expect(own).toEqual(expect.arrayContaining([{ unit: "stueck", grams: 90 }, { unit: "bund", grams: 150 }]));
    expect(await getPortions(neighbours, id)).toEqual([{ unit: "stueck", grams: 100 }]);
  });

  test("one volume tells the others", async () => {
    const id = await idOf("Petersilie");
    await savePortion(home, id, "dl", 25);
    const portions = await getPortions(home, id);
    expect(toGrams({ min: 1, max: 1 }, "l", portions)).toBeCloseTo(250);
    expect(toGrams({ min: 1, max: 1 }, "tl", portions)).toBeCloseTo(1.25);
    // A spoon of herbs has a weight of its own.
    expect(toGrams({ min: 1, max: 1 }, "el", portions)).toBe(4);
  });

  test("grams need no weight, and a weight is above zero", async () => {
    const id = await idOf("Zwiebel");
    for (const unit of ["g", "kg"] as const) await expect(savePortion(home, id, unit, 5)).rejects.toThrow(ZodError);
    for (const grams of [0, -1, Number.NaN, 1e9]) await expect(savePortion(home, id, "bund", grams)).rejects.toThrow(ZodError);
  });
});

test("several foods come at once with the weights and names of this household only", async () => {
  const [onion, flour] = [await idOf("Zwiebel"), await idOf("Mehl")];
  const per100g = { kcal: 380, protein: 33, fat: 12, carbs: 35 };
  const foreign = await createFood(neighbours, { name: "Riegel", section: "snacks", per100g });
  await savePortion(home, onion, "bund", 300);
  await savePortion(neighbours, onion, "bund", 999);
  await updateFoodPrefs(neighbours, onion, { displayName: "Bölle" });
  const found = await getFoods(home, [onion, flour, foreign]);
  expect([...found.keys()].sort()).toEqual([onion, flour].sort());
  expect(found.get(onion)).toMatchObject({ name: "Zwiebel" });
  expect(found.get(onion)!.portions).toEqual(await getPortions(home, onion));
  expect(found.get(onion)!.portions).toContainEqual({ unit: "bund", grams: 300 });
  expect(await getFoods(home, [])).toEqual(new Map());
});

test("only the pieces of an egg are always counted, also if the household has weighed them", async () => {
  const [egg, onion] = [await idOf("Ei"), await idOf("Zwiebel")];
  await savePortion(home, egg, "stueck", 60);
  await savePortion(home, egg, "packung", 360);
  const found = await getFoods(home, [egg, onion]);
  expect(found.get(egg)!.portions).toContainEqual({ unit: "stueck", grams: 60, isCounted: true });
  expect(found.get(egg)!.portions).toContainEqual({ unit: "packung", grams: 360 });
  expect(found.get(onion)!.portions).toContainEqual({ unit: "stueck", grams: 100 });
});

test("foods of another household, and unknown ones, do not exist", async () => {
  const foreign = await createFood(neighbours, { name: "Zaubertrank", section: "getraenke", per100g: BAR });
  for (const id of [foreign, NOBODY]) {
    await expect(confirmFoodName(home, "Trank", id)).rejects.toThrow(NotFoundError);
    await expect(updateFoodPrefs(home, id, { regular: true })).rejects.toThrow(NotFoundError);
    await expect(getPortions(home, id)).rejects.toThrow(NotFoundError);
    await expect(savePortion(home, id, "stueck", 5)).rejects.toThrow(NotFoundError);
  }
  await expect(getPortions(home, "keine-id")).rejects.toThrow(ZodError);
});

describe("preferences", () => {
  test("change one by one and leave the others alone", async () => {
    const id = await idOf("Milch");
    const view = async () => (await searchFoods(home, "Milch")).find((one) => one.id === id)!;
    await updateFoodPrefs(home, id, { regular: true });
    await setTracking(home, id, "amount");
    await updateFoodPrefs(home, id, {});
    expect(await view()).toMatchObject({ name: "Milch", regular: true, tracking: "amount", section: "milch_eier" });
    await updateFoodPrefs(home, id, { regular: false });
    expect(await view()).toMatchObject({ regular: false, tracking: "amount" });
  });
});

describe("seeding", () => {
  const snapshot = async () => ({
    foods: await db.select().from(food).orderBy(food.sourceId),
    terms: await db.select().from(foodTerm).orderBy(foodTerm.foodId, foodTerm.term, foodTerm.householdId),
    portions: await db.select().from(foodPortion).orderBy(foodPortion.foodId, foodPortion.unit, foodPortion.householdId),
  });
  /** Where a row lies. It moves whenever the row is written again. */
  const places = () =>
    db.execute(sql`
      select ctid::text from food union all select ctid::text from food_term union all select ctid::text from food_portion`);

  test("takes over every food of the file", async () => {
    const { foods: seeded, terms, portions } = await snapshot();
    expect(seeded).toHaveLength(data.foods.length);
    expect(terms).toHaveLength(data.foods.reduce((sum, one) => sum + Object.keys(one.terms).length, 0));
    expect(portions).toHaveLength(data.foods.reduce((sum, one) => sum + one.portions.length, 0));
  });

  test("again changes and writes nothing, even twice at once", async () => {
    const [before, placesBefore] = [await snapshot(), await places()];
    await Promise.all([seedFoods(data), seedFoods(data)]);
    expect(await snapshot()).toEqual(before);
    expect(await places()).toEqual(placesBefore);
  });

  test("leaves the database with the true number of rows, also if it has counted halfway", async () => {
    await db.delete(food);
    let seeding: Promise<void>;
    // As the automatic count can: the foods are written by then, but not there yet for anybody else.
    await whileLocked(sql`lock table food_portion in share mode`, async (waiting) => {
      seeding = seedFoods(data);
      await waiting(1);
      await db.execute(sql`analyze food, food_term`);
    });
    await seeding!;
    const { foods: seeded, terms, portions } = await snapshot();
    // If it takes a table for empty, a search needs minutes instead of milliseconds.
    expect(
      await db.execute(sql`
        select relname, reltuples::int as rows from pg_class
        where oid in ('food'::regclass, 'food_portion'::regclass, 'food_term'::regclass) order by relname`),
    ).toEqual([
      { relname: "food", rows: seeded.length }, { relname: "food_portion", rows: portions.length }, { relname: "food_term", rows: terms.length },
    ]);
    expect(seeded).toHaveLength(data.foods.length);
  });

  test("a new version of the source keeps IDs and everything the household decided", async () => {
    const [onion, apple] = [await idOf("Zwiebel"), await idOf("Apfel")];
    const own = await createFood(home, { name: "Riegel", section: "snacks", per100g: BAR });
    await updateFoodPrefs(home, onion, { displayName: "Bölle", section: "sonstiges", regular: true });
    await setTracking(home, onion, "simple");
    await savePortion(home, onion, "stueck", 70);
    await savePortion(home, onion, "bund", 150);
    await confirmFoodName(home, "Küchenzwiebel", onion);
    const next = data.foods
      .filter(({ name }) => name !== "Apfel")
      .map((one) =>
        one.name === "Zwiebel"
          ? {
              ...one, name: "Speisezwiebel", section: "vorrat", per100g: { ...one.per100g, kcal: 41 },
              extras: { fibre: 9, saturatedFat: null }, isProduce: false,
              portions: [{ unit: "stueck", grams: 110 }], terms: { speisezwiebel: "same" },
            }
          : one,
      );
    try {
      await seedFoods({ ...data, foods: next } as FoodData);
      expect((await searchFoods(home, "Bölle"))[0]).toMatchObject({
        id: onion, name: "Bölle", section: "sonstiges", tracking: "simple", regular: true, per100g: { kcal: 41 },
        extras: { fibre: 9, saturatedFat: null }, isProduce: false,
      });
      expect((await searchFoods(neighbours, "Speisezwiebel"))[0]).toMatchObject({ id: onion, name: "Speisezwiebel", section: "vorrat" });
      expect(await getPortions(home, onion)).toHaveLength(2);
      expect(await getPortions(home, onion)).toEqual(
        expect.arrayContaining([{ unit: "stueck", grams: 70 }, { unit: "bund", grams: 150 }]),
      );
      expect(await getPortions(neighbours, onion)).toEqual([{ unit: "stueck", grams: 110 }]);
      expect(await matchFood(home, "Küchenzwiebel")).toEqual({ foodId: onion, confidence: "confirmed" });
      expect(await matchFood(home, "Riegel")).toEqual({ foodId: own, confidence: "exact" });
      // A food that left the source stays for the recipes that use it, but is no longer offered.
      expect(await nameOf(apple)).toBe("Apfel");
      expect((await namesOf(home, "Apfel", 50))).not.toContain("Apfel");
    } finally {
      await seedFoods(data);
    }
  });
});
