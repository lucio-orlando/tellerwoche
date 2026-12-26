import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { foodPref } from "@/db/schema/foods";
import { plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays, timeInZurich } from "@/domain/dates";
import { changeContents } from "@/server/change-contents";
import { correctMeal, saveNewMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import { createFood, lockFoods, savePortion, updateFoodPrefs } from "@/server/foods";
import { changeList } from "@/server/list-change";
import type { MealInput } from "@/server/meal-input";
import { removePerson, saveGoals } from "@/server/people";
import { deleteMeal, saveMeal } from "@/server/plan";
import { takeBackScan } from "@/server/purchases";
import {
  archiveRecipe, fillUntouchedLines, findUntouchedLines, getRecipe, removeIngredient, saveIngredient, saveRecipe,
} from "@/server/recipes";
import { changeRange } from "@/server/shopping";
import { recordChange, setTracking, voidChange } from "@/server/stock";
import { emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";
import { activeList, expectRight, itemsOn, newList, setItem } from "./list-helpers";
import { grams, line, mark, newDish, newPerson, plan } from "./plan-helpers";
import { link, scanPackage } from "./scan-helpers";

vi.mock("next/headers", () => import("./next-headers"));

// Everything that the shopping list is calculated from, and every way to change it.

const TODAY = "2026-12-30";
const day = (days: number) => addDays(TODAY, days);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let mia: string;
let rice: string;
let milk: string;
let onion: string;
let dish: string;
let dinner: string;
let snack: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  home = await setupAdmin();
  mia = await newPerson(home, "Mia");
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g });
  milk = await createFood(home, { name: "Milch", section: "milch_eier", per100g });
  onion = await createFood(home, { name: "Zwiebel", section: "gemuese_fruechte", per100g });
  await savePortion(home, onion, "stueck", 100);
  dish = await newDish(home, [
    grams(500, rice),
    line("2 Zwiebeln", { quantity: { min: 2, max: 2 }, foodId: onion }),
    line("etwas Rätselhaftes", { status: "unresolved" }),
  ]);
  dinner = await plan(home, { date: day(1), recipeId: dish, eaters: [home.personId, mia] });
  dinnerInput = { ...place, type: "recipe", recipeId: dish, eaters: [home.personId, mia], guests: 0, servingsToCook: 2 };
  snack = await saveMeal(home, {
    type: "food", date: day(2), slot: "snack", foodId: rice, gramsByPerson: { [home.personId]: 50, [mia]: 70 },
  });
  return () => void vi.useRealTimers();
});

const start = () => newList(home, day(4));
const ingredient = async (index: number) => (await getRecipe(home, dish)).ingredients[index]!;
const check = (amount: number) => recordChange(home, { reason: "check", foodId: rice, grams: amount });
const place = { date: day(1), slot: "abendessen" } as const;
let dinnerInput: Extract<MealInput, { type: "recipe" }>;
const itemOf = async (foodId: string) => (await itemsOn((await activeList(home))!.id)).find((item) => item.foodId === foodId)!;

/** Removing a person leaves cooked meals alone. The stock is known, so what is given back changes the list. */
async function cookedThenRemoved(mealId: string): Promise<void> {
  await check(300);
  await mark(home, mealId, "cooked");
  await removePerson(home, mia);
}

const PLACES: Record<string, { before?: () => Promise<unknown>; change: (before: unknown) => Promise<unknown> }> = {
  "planning a meal": { change: () => plan(home, { date: day(3), recipeId: dish, eaters: [mia] }) },
  "planning a meal from the browser": {
    change: () => saveNewMeal(home, { ...dinnerInput, date: day(3) }, { newId: randomUUID(), isAgain: false }),
  },
  "changing a meal": {
    change: () => plan(home, { id: dinner, version: 1, date: day(1), recipeId: dish, eaters: [home.personId, mia], servingsToCook: 4 }),
  },
  "correcting a planned meal": {
    change: () => correctMeal(home, { ...dinnerInput, id: dinner, version: 1, servingsToCook: 6 }),
  },
  "correcting a cooked meal to a later day": {
    before: async () => (await mark(home, dinner, "cooked")).version,
    change: (version) => correctMeal(home, { ...dinnerInput, id: dinner, version: version as number, date: day(2) }),
  },
  "deleting a meal": { change: () => deleteMeal(home, dinner, { version: 1, withLeftovers: false }) },
  "marking a meal as cooked": { change: () => mark(home, dinner, "cooked") },
  "skipping a meal": { change: () => mark(home, dinner, "skipped") },
  "planning a meal again": { before: () => mark(home, dinner, "cooked"), change: () => mark(home, dinner, "planned") },
  "planning a meal again whose recipe has another food by now": {
    before: async () => {
      await mark(home, dinner, "cooked");
      await saveIngredient(home, dish, { ...(await ingredient(0)), foodId: milk });
    },
    change: () => mark(home, dinner, "planned"),
  },
  ...Object.fromEntries(
    (["planned", "skipped"] as const).map((status) => [
      `a meal that is ${status} after somebody who shared it was removed`,
      { before: () => cookedThenRemoved(snack), change: () => mark(home, snack, status) },
    ]),
  ),
  ...Object.fromEntries(
    (["planned", "skipped"] as const).map((status) => [
      `a meal that goes when it is ${status}, as it was only for somebody who was removed`,
      {
        before: async () => {
          const id = await saveMeal(home, { type: "food", date: day(1), slot: "snack", foodId: rice, gramsByPerson: { [mia]: 80 } });
          await cookedThenRemoved(id);
          return id;
        },
        change: async (id: unknown) => {
          await mark(home, id as string, status);
          expect(await db.$count(plannedMeal, eq(plannedMeal.id, id as string))).toBe(0);
        },
      },
    ]),
  ),
  "the servings of a recipe": { change: async () => saveRecipe(home, { ...(await getRecipe(home, dish)), servings: 4 }) },
  "taking the servings of a recipe out": { change: async () => saveRecipe(home, { ...(await getRecipe(home, dish)), servings: null }) },
  "the food of a line": { change: async () => saveIngredient(home, dish, { ...(await ingredient(0)), foodId: milk }) },
  "the amount of a line": {
    change: async () => saveIngredient(home, dish, { ...(await ingredient(0)), quantity: { min: 5, max: 5 } }),
  },
  "ignoring a line": { change: async () => saveIngredient(home, dish, { ...(await ingredient(2)), status: "ignored" }) },
  "the weight in a line": { change: async () => saveIngredient(home, dish, { ...(await ingredient(1)), grams: 300 }) },
  "a new line": {
    change: () => saveIngredient(home, dish, { originalLine: "1 l Milch", quantity: null, unit: null, foodId: milk, status: "ok" }),
  },
  "removing a line": { change: async () => removeIngredient(home, dish, await ingredient(0)) },
  "reading a line again": {
    change: async () => {
      const [[id, open]] = [...(await findUntouchedLines(home, dish))] as [[string, ReturnType<typeof line>]];
      await fillUntouchedLines(home, dish, new Map([[id, { ...open, ...grams(30, rice), originalLine: open.originalLine }]]));
    },
  },
  "the weight of a food": { change: () => savePortion(home, onion, "stueck", 150) },
  "the name of a food": { change: () => updateFoodPrefs(home, rice, { displayName: "Basmati" }) },
  "the section of a food": { change: () => updateFoodPrefs(home, rice, { section: "sonstiges" }) },
  "making a food regular": {
    before: () => recordChange(home, { reason: "check", foodId: milk, state: "low" }),
    change: () => updateFoodPrefs(home, milk, { regular: true }),
  },
  "switching the tracking": { change: () => setTracking(home, rice, "simple") },
  "checking the stock": { change: () => check(300) },
  "buying without the list": { change: () => recordChange(home, { reason: "bought", foodId: rice, grams: 100 }) },
  "scanning a package": { change: () => scanPackage(home, rice, 100) },
  "scanning a package of something that is ticked": {
    before: async () => setItem(home, (await itemOf(rice)).id, "bought"),
    change: () => scanPackage(home, rice, 100),
  },
  "taking a package back": { before: () => scanPackage(home, rice, 100), change: (id) => takeBackScan(home, id as string) },
  "saying what a new product is": { change: () => link(home, { food: { id: rice }, grams: 100 }) },
  "undoing a change of the stock": { before: () => check(300), change: (id) => voidChange(home, id as string) },
  "the last day of the list": { change: () => changeRange(home, { endDate: day(1) }) },
  "ticking an item": { change: async () => setItem(home, (await itemOf(rice)).id, "bought") },
  "unticking an item": {
    before: async () => setItem(home, (await itemOf(rice)).id, "bought"),
    change: async () => setItem(home, (await itemOf(rice)).id, "needed"),
  },
  "undoing a purchase of the list with the stock": {
    before: async () => {
      await setItem(home, (await itemOf(rice)).id, "bought");
      return (await itemOf(rice)).stockChangeId;
    },
    change: (id) => voidChange(home, id as string),
  },
  "ticking an item on a closed list": {
    before: async () => {
      const { id } = await itemOf(rice);
      await start();
      return id;
    },
    change: (id) => setItem(home, id as string, "bought"),
  },
  "unticking an item on a closed list": {
    before: async () => {
      const { id } = await itemOf(rice);
      await setItem(home, id, "bought");
      await start();
      return id;
    },
    change: (id) => setItem(home, id as string, "needed"),
  },
  "removing a person who has a single food": { change: () => removePerson(home, mia) },
};

const stored = async () => (await itemsOn((await activeList(home))!.id)).map(({ createdAt: _at, ...item }) => item);

describe("the active list follows", () => {
  test.each(Object.entries(PLACES))("%s", async (_name, { before, change }) => {
    await start();
    const made = await before?.();
    await expectRight(home, "before");
    const items = await stored();
    await change(made);
    expect(await stored(), "the change matters").not.toEqual(items);
    await expectRight(home, "after");
  });
});

test("the list stays the same for what it does not depend on", async () => {
  await start();
  const items = await stored();
  await newDish(home, [grams(500, milk)]);
  await archiveRecipe(home, dish);
  await saveGoals(home, mia, { kcal: 1000, protein: null, fat: null, carbs: null });
  const sourceMealId = await plan(home, { date: day(1), recipeId: await newDish(home, []), eaters: [mia], servingsToCook: 2 });
  await saveMeal(home, { type: "leftover", date: day(2), slot: "snack", sourceMealId, shares: { [mia]: 5000 } });
  await saveMeal(home, { type: "note", date: day(1), slot: "snack", text: "Pizzeria", eaters: [mia] });
  expect(await stored()).toEqual(items);
  await expectRight(home);
});

test("two changes in one transaction, one after the other, both count", async () => {
  await start();
  await db.transaction(async (tx) => {
    await changeList(home, () => tx.update(plannedMeal).set({ servingsToCook: 4 }).where(eq(plannedMeal.id, dinner)), tx);
    await changeList(home, () => tx.update(plannedMeal).set({ servingsToCook: 6 }).where(eq(plannedMeal.id, dinner)), tx);
  });
  await expectRight(home);
});

test("the contents of a meal are changed like everything else that the list depends on", async () => {
  await start();
  await changeContents(home, (tx) => tx.update(recipe).set({ servings: 1 }).where(eq(recipe.id, dish)));
  await expectRight(home);
});

describe("whoever forgets the list is found", () => {
  test("a change of the stock without it fails", async () => {
    await expect(db.transaction((tx) => lockFoods(tx, home, [rice]))).rejects.toThrow(/changeList/);
    expect(await db.select().from(foodPref).where(eq(foodPref.foodId, rice))).toEqual([]);
  });

  /** Functions that write to one of the tables below without `changeList`, and why the list stays right. */
  const HARMLESS: Record<string, string> = {
    "foods.ts createFood": "nobody can have planned a new food",
    "recipes.ts createRecipe": "nobody can have planned a new recipe",
    "recipes.ts setArchived": "planned meals keep an archived recipe",
    "meal-settling.ts settle": "a meal that is over counts as eaten before it is settled",
    "stock.ts readSettled": "only reads",
    "foods.ts confirmFoodName": "only new recipes use it",
    "people.ts saveGoals": "however a dish is split, as much of it is cooked",
    "logins.ts changeLogin": "the same, for the goals of a login",
    "people.ts savePerson": "writes only the name",
    "shopping.ts inOneMoment": "only reads",
  };
  const TABLES = "plannedMeal|mealShare|recipe|recipeIngredient|food|foodPref|foodPortion|stockChange";

  /** Directly, or by way of the functions that take meals apart. */
  const WRITES = new RegExp(
    `\\.(insert|update|delete)\\((${TABLES})\\)|insert into \\$\\{(${TABLES})\\}|from "\\./(meal-shares|meal-settling)"`,
  );
  const withoutComments = (text: string) => text.replace(/\/\*[^]*?\*\/|(?<![:"'`\w])\/\/.*$/gm, "");

  test("every function that opens a transaction in a file that writes meals, recipes, foods or stock", async () => {
    const folder = "src/server";
    const files = (await readdir(folder, { recursive: true })).filter((name) => name.endsWith(".ts"));
    const found: string[] = [];
    for (const name of files) {
      const text = withoutComments(await readFile(join(folder, name), "utf8"));
      if (!WRITES.test(text)) continue;
      // Declarations start at the beginning of a line.
      for (const part of text.split(/^(?=export |async |function |const |type |class )/m)) {
        const own = /\bdb\.transaction\(|\bwhenConfirmed\(|\bdb\s*\.(insert|update|delete)\(|: Executor = db[^]*\.(insert|update|delete)\(/.test(part);
        const called = /(?:function|const) (\w+)/.exec(part)?.[1];
        if (own && !/\bchange(List|Contents)\(/.test(part)) found.push(`${name} ${called}`);
      }
    }
    expect(found.sort()).toEqual(Object.keys(HARMLESS).sort());
  });
});
