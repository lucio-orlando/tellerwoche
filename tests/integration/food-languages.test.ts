import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import data from "../../data/foods.json";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { product } from "@/db/schema/products";
import { type FoodData, seedFoods } from "@/db/seed-foods";
import { addDays, todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createFood, getFoods, matchFood, searchFoods, updateFoodPrefs } from "@/server/foods";
import { getPantry } from "@/server/pantry";
import { saveMeal } from "@/server/plan";
import { changeProduct, getProducts, linkProduct } from "@/server/products";
import { getQuickCheck } from "@/server/quick-check";
import { getActiveList } from "@/server/shopping";
import { startDatabase } from "./auth-helpers";
import { activeList, itemsOn, newList, setItem } from "./list-helpers";
import { mealOf, newHousehold } from "./plan-helpers";

const NAMES = ["Zwiebel", "Apfel", "Aubergine", "Milch", "Pfirsich"];
const TOMORROW = addDays(todayInZurich(), 1);

let database: Awaited<ReturnType<typeof startDatabase>>;
let german: MemberCtx;
let english: MemberCtx;
let spanish: MemberCtx;
let french: MemberCtx;
let italian: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
  const foods = (data as FoodData).foods.filter(({ name }) => NAMES.includes(name));
  await seedFoods({ ...(data as FoodData), foods });
});
afterAll(() => database.stop());
beforeEach(async () => {
  await db.delete(household);
  german = await newHousehold();
  [english, spanish, french, italian] = (["en", "es", "fr", "it"] as const).map((language) => ({ ...german, language })) as [MemberCtx, MemberCtx, MemberCtx, MemberCtx];
});

const idOf = async (name: string) =>
  (await db.select({ id: food.id }).from(food).where(and(eq(food.name, name), isNull(food.householdId))))[0]!.id;
const nameFor = async (ctx: MemberCtx, id: string) => (await getFoods(ctx, [id])).get(id)!.name;
const namesFor = (id: string) => Promise.all([german, english, spanish, french, italian].map((ctx) => nameFor(ctx, id)));
const eat = async (name: string) => {
  const foodId = await idOf(name);
  await saveMeal(german, { type: "food", date: TOMORROW, slot: "abendessen", foodId, gramsByPerson: { [german.personId]: 300 } });
};

describe("the name of a food", () => {
  test("is in the language of whoever reads it", async () => {
    expect(await namesFor(await idOf("Zwiebel"))).toEqual(["Zwiebel", "Onion", "Cebolla", "Oignon", "Cipolla"]);
  });

  test("stays what the household has called it", async () => {
    const onion = await idOf("Zwiebel");
    await updateFoodPrefs(german, onion, { displayName: "Bölle" });
    expect(await namesFor(onion)).toEqual(["Bölle", "Bölle", "Bölle", "Bölle", "Bölle"]);
    const own = await createFood(spanish, { name: "Barrita", section: "snacks", per100g: { kcal: 380, protein: 33, fat: 12, carbs: 35 } });
    expect(await namesFor(own)).toEqual(["Barrita", "Barrita", "Barrita", "Barrita", "Barrita"]);
  });

  test("comes with the German one of the source only for those who read German", async () => {
    const onion = await idOf("Zwiebel");
    const sourceNames = [german, english, spanish, french, italian].map(async (ctx) => (await getFoods(ctx, [onion])).get(onion)!.sourceName);
    expect(await Promise.all(sourceNames)).toEqual(["Zwiebel, roh", null, null, null, null]);
  });
});

describe("a name in another language", () => {
  test.each(["Melocotón", "melocoton", "peach", "Pfirsich", "meloc", "pêche", "peche", "pesca"])("%s finds the food while typing, for everybody", async (query) => {
    const [found] = await searchFoods(german, query);
    expect(found).toMatchObject({ name: "Pfirsich" });
    expect((await searchFoods(spanish, query))[0]).toMatchObject({ id: found!.id, name: "Melocotón" });
  });

  test("is only a suggestion in a recipe, unless somebody has decided that it is the same", async () => {
    expect(await matchFood(german, "peach")).toEqual({ foodId: await idOf("Pfirsich"), confidence: "fuzzy" });
    expect(await matchFood(german, "onion")).toEqual({ foodId: await idOf("Zwiebel"), confidence: "exact" });
    // A German word with a typing error means no Spanish or English one.
    expect(await matchFood(german, "peachi")).toBeNull();
    expect(await matchFood(german, "Pfirsihc")).toMatchObject({ confidence: "fuzzy" });
  });
});

describe("what others read as well", () => {
  test("the list is stored in one language, and shown in that of the reader", async () => {
    await eat("Zwiebel");
    await eat("Apfel");
    await newList(spanish, TOMORROW);
    const { id } = (await activeList(german))!;
    expect((await itemsOn(id)).map(({ text }) => text)).toEqual(["Apfel", "Zwiebel"]);
    const textsFor = async (ctx: MemberCtx) => (await getActiveList(ctx))!.items.map(({ text }) => text);
    expect(await textsFor(german)).toEqual(["Apfel", "Zwiebel"]);
    expect(await textsFor(english)).toEqual(["Apple", "Onion"]);
    expect(await textsFor(spanish)).toEqual(["Cebolla", "Manzana"]);
    const [onion] = (await getActiveList(spanish))!.items;
    await setItem(spanish, onion!.id, "bought");
    expect((await itemsOn(id)).map(({ text, state }) => [text, state])).toEqual([["Apfel", "needed"], ["Zwiebel", "bought"]]);
    expect(await textsFor(english)).toEqual(["Apple", "Onion"]);
  });

  test("the meals that the list is for, and those of the week", async () => {
    await eat("Zwiebel");
    await newList(german, TOMORROW);
    const { meals } = (await getActiveList(english))!;
    expect(meals).toMatchObject([{ title: "Onion" }]);
    expect((await mealOf(spanish, meals[0]!.id, TOMORROW, "food")).title).toBe("Cebolla");
  });

  test("a product without a name gets the one that is stored", async () => {
    const opId = crypto.randomUUID();
    const answer = await linkProduct(spanish, { opId, barcode: "7610000000011", name: null, grams: 500, food: { id: await idOf("Zwiebel") } });
    expect(answer).toMatchObject({ result: "booked", product: { name: "Cebolla" }, food: { name: "Cebolla" } });
    expect(await db.select({ name: product.name }).from(product)).toEqual([{ name: "Zwiebel" }]);
    const [seen] = await getProducts(english);
    expect(seen).toMatchObject({ name: "Onion", grams: 500 });
    // Whoever corrects only the weight has not named it.
    await changeProduct(english, { id: seen!.id, version: seen!.version, name: "Onion", grams: 750, foodId: seen!.food.id });
    expect(await getProducts(spanish)).toMatchObject([{ name: "Cebolla", grams: 750 }]);
    // Nor has whoever corrects what is in it.
    const milk = await idOf("Milch");
    await changeProduct(spanish, { id: seen!.id, version: seen!.version + 1, name: "Cebolla", grams: 750, foodId: milk });
    expect(await getProducts(german)).toMatchObject([{ name: "Zwiebel", food: { name: "Milch" } }]);
    await changeProduct(english, { id: seen!.id, version: seen!.version + 2, name: "Red ones", grams: 750, foodId: seen!.food.id });
    expect(await getProducts(german)).toMatchObject([{ name: "Red ones" }]);
  });

  test("what is at home, and the questions before shopping", async () => {
    await updateFoodPrefs(german, await idOf("Milch"), { regular: true });
    await eat("Zwiebel");
    expect((await getPantry(english)).map(({ name }) => name)).toContain("Milk");
    await newList(german, TOMORROW);
    expect((await getQuickCheck(spanish, { endDate: TOMORROW })).map(({ name }) => name)).toContain("Cebolla");
  });
});
