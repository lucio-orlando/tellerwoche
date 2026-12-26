import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { shoppingList } from "@/db/schema/shopping";
import { addDays, timeInZurich } from "@/domain/dates";
import { correctMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import { createFood, savePortion, updateFoodPrefs } from "@/server/foods";
import { settlePastMeals } from "@/server/meal-settling";
import { deleteMeal, saveMeal } from "@/server/plan";
import { takeBackScan } from "@/server/purchases";
import { getRecipe, saveIngredient, saveRecipe } from "@/server/recipes";
import { createList } from "@/server/shopping";
import { recordChange, setTracking, voidChange } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";
import { activeList, addItem, expectRight, itemsOn, newList, readList, removeItem, setItem } from "./list-helpers";
import { grams, mark, newDish, newHousehold, outcome, plan } from "./plan-helpers";
import { link, newProduct, scanPackage } from "./scan-helpers";
import { clock, gramsOf, ledgerOf } from "./stock-helpers";

const TODAY = "2026-12-30";
const day = (days: number) => addDays(TODAY, days);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
/** In the order in which foods are locked. */
let first: string;
let second: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  home = await newHousehold("Anna");
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const foods = [
    await createFood(home, { name: "Reis", section: "vorrat", per100g }),
    await createFood(home, { name: "Linsen", section: "vorrat", per100g }),
  ];
  [first, second] = foods.sort() as [string, string];
  for (const id of foods) await check(id, 100);
  // There is enough of it. It is only planned so that every calculation has to lock the first food.
  await eat(first, 10, day(3));
  // Known before, as saving a product already waits for the household.
  await newProduct(home, second, 600);
  return () => void vi.useRealTimers();
});

const check = (foodId: string, amount: number) => recordChange(home, { reason: "check", foodId, grams: amount });
const eat = (foodId: string, amount: number, date = day(1), change: { id?: string; version?: number } = {}) =>
  saveMeal(home, { type: "food", date, slot: "abendessen", foodId, gramsByPerson: { [home.personId]: amount }, ...change });
const cookBoth = async (date: string) =>
  plan(home, { date, recipeId: await newDish(home, [grams(30, first), grams(40, second)], { servings: 1 }), eaters: [home.personId] });
const start = () => newList(home, day(4));
const itemOf = async (foodId: string) => (await itemsOn((await activeList(home))!.id)).find((item) => item.foodId === foodId)!;

type Work = () => Promise<unknown>;
/** Where everybody stops until all are there: at the list, or later, at the first food. */
const STOPS = { list: () => sql`select 1 from household for update`, food: () => sql`select 1 from food_pref where food_id = ${first} for update` };
const ORDERS = [["list", false], ["list", true], ["food", false], ["food", true]] as const;

async function meet(stop: keyof typeof STOPS, isReversed: boolean, one: Work, other: Work): Promise<unknown[]> {
  const results: Promise<unknown>[] = [];
  await whileLocked(STOPS[stop](), async (waiting) => {
    for (const [i, work] of (isReversed ? [other, one] : [one, other]).entries()) {
      results.push(outcome(work()));
      await waiting(i + 1);
    }
  });
  const done = await Promise.all(results);
  return isReversed ? done.reverse() : done;
}

/** Runs the change while somebody holds the first food, and checks that it has not locked the second one yet. */
async function waitsForFirst(change: Work): Promise<void> {
  let result: Promise<unknown> = Promise.resolve();
  await whileLocked(STOPS.food(), async (waiting, tx) => {
    result = outcome(change());
    await waiting(1);
    // Fails at once if somebody has it already, who would then wait for us and we for them.
    await tx.execute(sql`select 1 from food_pref where food_id = ${second} for update nowait`);
  });
  expect(await result).toBe("done");
  await expectRight(home);
}

describe.each(ORDERS)("two changes that meet at the %s, reversed: %s", (stop, isReversed) => {
  test("ticking, and saving a meal", async () => {
    await eat(second, 500);
    await start();
    const { id, text: name } = await itemOf(second);
    const done = await meet(stop, isReversed, () => setItem(home, id, "bought"), () => eat(second, 300, day(2)));
    expect(done).toEqual(["done", "done"]);
    await expectRight(home);
    // Whoever saves first makes the item larger, and still only what was on the screen is bought.
    expect(await gramsOf(home, second)).toBe(500);
    expect(await readList(home)).toContain(`${name} 300`);
  });

  test("ticking, and settling", async () => {
    await cookBoth(TODAY);
    await eat(second, 500, day(2));
    await start();
    const id = (await itemOf(second)).id;
    clock(day(1), "08:00");
    const done = await meet(stop, isReversed, () => setItem(home, id, "bought"), () => settlePastMeals(home));
    expect(done).toEqual(["done", "done"]);
    await expectRight(home);
    expect((await ledgerOf(home)).filter(({ reason }) => reason === "cooked")).toHaveLength(2);
    expect(await gramsOf(home, second)).toBe(500);
  });

  test("a meal marked as cooked that uses the second food only, and settling one with both", async () => {
    await cookBoth(TODAY);
    const id = await eat(second, 20, day(1));
    await start();
    clock(day(1), "08:00");
    const done = await meet(stop, isReversed, () => mark(home, id, "cooked"), () => settlePastMeals(home));
    expect(done).toEqual(["done", "done"]);
    await expectRight(home);
    expect([await gramsOf(home, first), await gramsOf(home, second)]).toEqual([70, 40]);
  });

  test("correcting a past meal, now with both foods, and settling one with both", async () => {
    const id = await eat(second, 20, TODAY);
    await cookBoth(TODAY);
    await start();
    clock(day(1), "08:00");
    const version = (await mark(home, id, "cooked")).version!;
    await cookBoth(TODAY);
    const recipeId = await newDish(home, [grams(5, first), grams(6, second)], { servings: 1 });
    const correct = () =>
      correctMeal(home, {
        id, version, type: "recipe", date: TODAY, slot: "abendessen", recipeId, servingsToCook: 1, guests: 0,
        eaters: [home.personId],
      });
    expect(await meet(stop, isReversed, correct, () => settlePastMeals(home))).toEqual(["done", "done"]);
    await expectRight(home);
    expect([await gramsOf(home, first), await gramsOf(home, second)]).toEqual([100 - 30 - 30 - 5, 100 - 40 - 40 - 6]);
  });

  test("two people who tick the same item buy it once", async () => {
    await eat(second, 500);
    await start();
    const id = (await itemOf(second)).id;
    const tick = () => setItem(home, id, "bought");
    expect(await meet(stop, isReversed, tick, tick)).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(500);
    await expectRight(home);
  });

  test("two people, one of whom ticks what the other one unticks", async () => {
    await eat(first, 500);
    await eat(second, 500);
    await start();
    const [one, other] = [(await itemOf(first)).id, (await itemOf(second)).id];
    await setItem(home, other, "bought");
    const done = await meet(stop, isReversed, () => setItem(home, one, "bought"), () => setItem(home, other, "needed"));
    expect(done).toEqual(["done", "done"]);
    expect([await gramsOf(home, first), await gramsOf(home, second)]).toEqual([510, 100]);
    await expectRight(home);
  });

  test("the same request twice counts once", async () => {
    await eat(second, 500);
    await start();
    const [id, opId] = [(await itemOf(second)).id, crypto.randomUUID()];
    const answers: unknown[] = [];
    const tick = async () => answers.push(await setItem(home, id, "bought", { opId }));
    await meet(stop, isReversed, tick, tick);
    expect(answers.toSorted()).toEqual(["applied", "duplicate"]);
    expect(await gramsOf(home, second)).toBe(500);
  });

  test("ticking, and switching the tracking", async () => {
    await eat(second, 500);
    await start();
    const id = (await itemOf(second)).id;
    const done = await meet(stop, isReversed, () => setItem(home, id, "bought"), () => setTracking(home, second, "simple"));
    expect(done).toEqual(["done", "done"]);
    await expectRight(home);
    // Bought first, it is there as well. Switched first, 100 g were there, so nothing was missing any more.
    expect((await ledgerOf(home)).at(-1)).toMatchObject({ state: "have" });
  });

  test("ticking, and a new list", async () => {
    await eat(second, 500);
    await start();
    const id = (await itemOf(second)).id;
    expect(await meet(stop, isReversed, () => setItem(home, id, "bought"), start)).toEqual(["done", "done"]);
    expect((await readList(home)).filter((text) => !text.endsWith("bought"))).toEqual([]);
    expect(await gramsOf(home, second)).toBe(500);
  });

  test("two phones with the same line of a closed list", async () => {
    await eat(second, 500);
    await start();
    const { id: old } = await itemOf(second);
    await start();
    await eat(second, 600, day(2));
    const answers: string[] = [];
    const tick = async () => answers.push(await setItem(home, old, "bought", { grams: 400 }));
    await meet(stop, isReversed, tick, tick);
    expect(answers.toSorted()).toEqual(["applied", "rejected: not_needed"]);
    expect(await gramsOf(home, second)).toBe(500);
    await expectRight(home);
  });

  test("two people who tick the same item with other amounts", async () => {
    await eat(second, 500);
    await start();
    const { id } = await itemOf(second);
    const answers: string[] = [];
    const tick = (amount: number) => async () => answers.push(await setItem(home, id, "bought", { grams: amount }));
    await meet(stop, isReversed, tick(400), tick(1000));
    expect(answers.toSorted()).toEqual(["applied", "rejected: already_settled"]);
    expect(await gramsOf(home, second)).toBe(isReversed ? 1100 : 500);
    await expectRight(home);
  });

  test("two people who correct the same amount", async () => {
    await eat(second, 500);
    await start();
    const { id } = await itemOf(second);
    await setItem(home, id, "bought", { grams: 200 });
    const answers: string[] = [];
    const correct = (amount: number) => async () => answers.push(await setItem(home, id, "bought", { grams: amount, corrects: 200 }));
    await meet(stop, isReversed, correct(400), correct(1000));
    expect(answers.toSorted()).toEqual(["applied", "rejected: already_settled"]);
    expect(await gramsOf(home, second)).toBe(isReversed ? 1100 : 500);
    await expectRight(home);
  });

  test("ticking on the active list, and on a phone with the closed one", async () => {
    await eat(second, 500);
    await start();
    const { id: old } = await itemOf(second);
    await start();
    const { id } = await itemOf(second);
    // More than the old list knows of, so that something stays open.
    await eat(second, 600, day(2));
    const answers: string[] = [];
    const tick = (itemId: string) => async () => answers.push(await setItem(home, itemId, "bought", { grams: 400 }));
    await meet(stop, isReversed, tick(id), tick(old));
    expect(answers.toSorted()).toEqual(["applied", isReversed ? "applied" : "rejected: not_needed"]);
    expect(await gramsOf(home, second)).toBe(500);
    await expectRight(home);
  });

  test("unticking, and undoing the same purchase with the stock", async () => {
    await eat(second, 500);
    await start();
    const { id } = await itemOf(second);
    await setItem(home, id, "bought");
    const { id: change } = (await ledgerOf(home)).at(-1)!;
    const done = await meet(stop, isReversed, () => setItem(home, id, "needed"), () => voidChange(home, change));
    expect(done).toEqual(["done", "done"]);
    expect(await itemOf(second)).toMatchObject({ id, state: "needed", stockChangeId: null, grams: 400 });
    expect(await gramsOf(home, second)).toBe(100);
    await expectRight(home);
  });

  test("scanning a package, and ticking the same item", async () => {
    await eat(second, 500);
    await start();
    const { id } = await itemOf(second);
    const done = await meet(stop, isReversed, () => scanPackage(home, second, 600), () => setItem(home, id, "bought", { grams: 400 }));
    expect(done).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(700);
    expect(await itemOf(second)).toMatchObject({ id, state: "bought", grams: 600 });
    await expectRight(home);
  });

  test("scanning a package, and unticking the item", async () => {
    await eat(second, 500);
    await start();
    const { id } = await itemOf(second);
    await setItem(home, id, "bought");
    const done = await meet(stop, isReversed, () => scanPackage(home, second, 600), () => setItem(home, id, "needed"));
    expect(done).toEqual(["done", "done"]);
    // Scanned first, the package belonged to the tick and goes with it.
    expect(await gramsOf(home, second)).toBe(isReversed ? 700 : 100);
    await expectRight(home);
  });

  test("scanning a package, and a new list", async () => {
    await eat(second, 500);
    await start();
    await setItem(home, (await itemOf(second)).id, "bought");
    expect(await meet(stop, isReversed, () => scanPackage(home, second, 600), start)).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(700);
    await expectRight(home);
  });

  test("scanning a package, and settling", async () => {
    await cookBoth(TODAY);
    await eat(second, 500, day(2));
    await start();
    clock(day(1), "08:00");
    const done = await meet(stop, isReversed, () => scanPackage(home, second, 600), () => settlePastMeals(home));
    expect(done).toEqual(["done", "done"]);
    expect((await ledgerOf(home)).filter(({ reason }) => reason === "cooked")).toHaveLength(2);
    expect(await gramsOf(home, second)).toBe(100 - 40 + 600);
    await expectRight(home);
  });

  test("the same package twice counts once", async () => {
    await start();
    const opId = crypto.randomUUID();
    const scan = () => scanPackage(home, second, 600, opId);
    expect(await meet(stop, isReversed, scan, scan)).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(700);
  });

  test("two packages of the same product count twice", async () => {
    await eat(second, 500);
    await start();
    await setItem(home, (await itemOf(second)).id, "bought");
    const scan = () => scanPackage(home, second, 600);
    expect(await meet(stop, isReversed, scan, scan)).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(1300);
    await expectRight(home);
  });

  test("taking a package back, twice at once", async () => {
    await start();
    const id = await scanPackage(home, second, 600);
    const takeBack = () => takeBackScan(home, id);
    expect(await meet(stop, isReversed, takeBack, takeBack)).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(100);
  });

  test("taking a package back, and scanning the next one", async () => {
    await eat(second, 500);
    await start();
    await setItem(home, (await itemOf(second)).id, "bought");
    const scanned = await scanPackage(home, second, 600);
    const done = await meet(stop, isReversed, () => takeBackScan(home, scanned), () => scanPackage(home, second, 600));
    expect(done).toEqual(["done", "done"]);
    expect(await gramsOf(home, second)).toBe(700);
    await expectRight(home);
  });
});

test.each([false, true])("taking a package back, and ticking what it has ticked, reversed: %s", async (isReversed) => {
  await eat(second, 500);
  await start();
  const { id } = await itemOf(second);
  const scanned = await scanPackage(home, second, 600);
  const tick = () => setItem(home, id, "bought", { grams: 400 });
  expect(await meet("list", isReversed, () => takeBackScan(home, scanned), tick)).toEqual(["done", "done"]);
  // Ticked first, the item was ticked by the package, and is open again without it.
  expect(await gramsOf(home, second)).toBe(isReversed ? 100 : 500);
  await expectRight(home);
});

describe("the first list", () => {
  test.each([false, true])("misses no meal that is saved at the same moment, reversed: %s", async (isReversed) => {
    expect(await meet("list", isReversed, start, () => eat(second, 500))).toEqual(["done", "done"]);
    await expectRight(home);
    expect(await itemOf(second)).toBeDefined();
  });

  test("misses no meal that is written while the list waits", async () => {
    let list: Promise<unknown> = Promise.resolve();
    // The meal is written but not visible yet, when somebody starts the list.
    await whileLocked(sql`lock table meal_share in exclusive mode`, async (waiting) => {
      const saved = outcome(eat(second, 500));
      await waiting(1);
      list = Promise.all([outcome(start()), saved]);
      await waiting(2);
    });
    expect(await list).toEqual(["done", "done"]);
    await expectRight(home);
    expect(await itemOf(second)).toBeDefined();
  });

});

describe("a change of the second food waits for the first without holding the second", () => {
  let meal: string;
  let change: string;
  let scanned: string;
  const ACTIONS: Record<string, Work> = {
    "a package": () => scanPackage(home, second, 600),
    "a package less": () => takeBackScan(home, scanned),
    "a new product": () => link(home, { food: { id: second } }),
    check: () => check(second, 50),
    purchase: () => recordChange(home, { reason: "bought", foodId: second, grams: 50 }),
    undo: () => voidChange(home, change),
    tick: async () => setItem(home, (await itemOf(second)).id, "bought"),
    "have it": async () => setItem(home, (await itemOf(second)).id, "have"),
    cooked: () => mark(home, meal, "cooked"),
    "planned again": () => mark(home, meal, "planned"),
    tracking: () => setTracking(home, second, "simple"),
    settings: () => updateFoodPrefs(home, second, { regular: true }),
    weight: () => savePortion(home, second, "stueck", 50),
    "a meal": () => eat(second, 10),
    "a meal less": () => deleteMeal(home, meal, { version: 1, withLeftovers: false }),
    correction: () =>
      correctMeal(home, {
        id: meal, version: 1, type: "food", date: day(1), slot: "abendessen", foodId: second,
        gramsByPerson: { [home.personId]: 20 },
      }),
    "a recipe": async () => {
      const recipeId = await newDish(home, [grams(5, second)]);
      return saveRecipe(home, { ...(await getRecipe(home, recipeId)), servings: 7 });
    },
  };

  test.each(Object.keys(ACTIONS))("%s", async (name) => {
    await cookBoth(day(1));
    meal = await eat(second, 500);
    if (name === "planned again") await mark(home, meal, "cooked");
    else change = await check(second, 60);
    scanned = await scanPackage(home, second, 5);
    await start();
    await waitsForFirst(ACTIONS[name]!);
  });
});

describe("the first food is locked with the second, whatever the reason:", () => {
  beforeEach(async () => {
    await db.delete(plannedMeal);
    await start();
  });

  test("a single food", async () => {
    await eat(first, 10);
    await waitsForFirst(() => check(second, 50));
  });

  test("a recipe", async () => {
    await cookBoth(day(1));
    await waitsForFirst(() => check(second, 50));
  });

  test("being regular", async () => {
    await updateFoodPrefs(home, first, { regular: true });
    await waitsForFirst(() => check(second, 50));
  });

  test("a cooked meal that is corrected and needs it no more", async () => {
    const id = await eat(first, 10);
    const version = (await mark(home, id, "cooked")).version!;
    const corrected = { type: "food", date: day(1), slot: "abendessen", foodId: second, gramsByPerson: { [home.personId]: 20 } } as const;
    await waitsForFirst(() => correctMeal(home, { ...corrected, id, version }));
    expect(await gramsOf(home, first)).toBe(100);
  });

  test("a recipe that has got it since it was cooked", async () => {
    const recipeId = await newDish(home, [grams(30, second)], { servings: 1 });
    const id = await plan(home, { date: day(1), recipeId, eaters: [home.personId] });
    await mark(home, id, "cooked");
    const added = { originalLine: "5 g", quantity: { min: 5, max: 5 }, unit: "g", foodId: first, status: "ok" } as const;
    await saveIngredient(home, recipeId, added);
    await waitsForFirst(() => mark(home, id, "planned"));
  });
});

describe("started by two people at once, there is one new list, also", () => {
  test.each(["the first", "a later"])("%s", async (which) => {
    await eat(second, 500);
    const replaces = which === "the first" ? null : await start();
    const before = await db.$count(shoppingList);
    const ids: string[] = [];
    const startOne = (days: number) => async () => ids.push(await createList(home, { endDate: day(days), carryOver: true, replaces }));
    expect(await meet("list", false, startOne(4), startOne(6))).toEqual(["done", "done"]);
    expect(await db.$count(shoppingList)).toBe(before + 1);
    const list = (await activeList(home))!;
    expect(ids).toEqual([list.id, list.id]);
    expect(list).toMatchObject({ endDate: day(4) });
    await expectRight(home);
  });
});

test("two people who remove the same item at once, and one who ticks it", async () => {
  const listId = await start();
  await addItem(home, listId, "Kerzen");
  const [item] = await itemsOn(listId);
  const answers: string[] = [];
  const remove = async () => answers.push(await removeItem(home, item!.id));
  await meet("list", false, remove, remove);
  expect(answers).toEqual(["applied", "applied"]);
  expect(await setItem(home, item!.id, "bought")).toBe("rejected: gone");
  expect(await itemsOn(listId)).toEqual([]);
});

test("two people who add something at once both find it", async () => {
  const listId = await start();
  const add = (text: string) => () => addItem(home, listId, text);
  await meet("list", false, add("Kerzen"), add("Zeitung"));
  expect(await readList(home)).toEqual(["Kerzen", "Zeitung"]);
});
