import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household, person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { addDays, timeInZurich } from "@/domain/dates";
import { correctMeal } from "@/server/correct-meal";
import { ConflictError, NotFoundError } from "@/server/errors";
import type { MealInput } from "@/server/meal-input";
import { settlePastMeals } from "@/server/meal-settling";
import { leaveMeals } from "@/server/meal-shares";
import { deleteMeal, getWeek, HasLeftoversError, LeftoverTooEarlyError, NotEnoughLeftError, saveMeal } from "@/server/plan";
import { getRecipe, saveIngredient } from "@/server/recipes";
import { getStock, recordChange, setTracking } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";
import { grams, mark, newDish, newHousehold, newPerson, outcome, sharesOf } from "./plan-helpers";
import { clock, gramsOf, ledgerOf, newKitchen, storedMeal } from "./stock-helpers";

const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW] = [addDays(TODAY, -1), addDays(TODAY, 1)];

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;
let id: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
/** Yesterday's dinner for two is settled: 200 g of 1000 g rice are gone, and 400 g of 1000 g chicken. */
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(YESTERDAY, "08:00");
  await db.delete(household);
  kitchen = await newKitchen();
  for (const foodId of [kitchen.rice, kitchen.chicken]) await recordChange(kitchen.home, { reason: "check", foodId, grams: 1000 });
  id = await saveMeal(kitchen.home, dinner());
  clock(TODAY, "12:00");
  await getWeek(kitchen.home, TODAY);
  return () => void vi.useRealTimers();
});

type RecipeMeal = Extract<MealInput, { type: "recipe" }>;
const dinner = (more: Partial<RecipeMeal> = {}): RecipeMeal => ({
  type: "recipe", date: YESTERDAY, slot: "abendessen", recipeId: kitchen.dish, servingsToCook: 2, eaters: [kitchen.anna, kitchen.beat], guests: 0, ...more,
});
const versionOf = async (mealId: string) => (await storedMeal(mealId))!.version;
/** By somebody who has just looked at it, unless another version is given. */
const correct = async (more: Partial<RecipeMeal> = {}, version?: number) =>
  correctMeal(kitchen.home, { ...dinner(more), id, version: version ?? (await versionOf(id)) });
const leftover = (date: string, share = 2000): MealInput => ({
  type: "leftover", date, slot: "mittagessen", sourceMealId: id, shares: { [kitchen.anna]: share },
});
const stock = async () => [await gramsOf(kitchen.home, kitchen.rice), await gramsOf(kitchen.home, kitchen.chicken)];
const kcalOfAnna = async (mealId = id) => (await storedMeal(mealId))!.snapshot![kitchen.anna]!.macros.kcal;
/** When the food of a meal came off the stock. */
const since = async (mealId: string) =>
  (await ledgerOf(kitchen.home)).filter((row) => row.mealId === mealId && !row.voidedAt).map(({ at }) => at);
const everything = async () => ({
  meals: await db.select().from(plannedMeal).orderBy(plannedMeal.id),
  shares: await db.select().from(mealShare).orderBy(mealShare.mealId, mealShare.personId),
  ledger: await ledgerOf(kitchen.home),
});

describe("correcting a settled meal", () => {
  test("gives its food back and takes what was really used, as of then", async () => {
    expect(await stock()).toEqual([800, 600]);
    await correct({ servingsToCook: 4 });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", version: 2, servingsToCook: 4, leftoverShare: 5000 });
    expect(await stock()).toEqual([600, 200]);
    expect(await kcalOfAnna()).toBeCloseTo(570);
    expect(await since(id)).toEqual(Array(2).fill(timeInZurich(YESTERDAY, "21:00")));
  });

  test("into something else changes the foods with it", async () => {
    await correctMeal(kitchen.home, { type: "food", id, version: 1, date: YESTERDAY, slot: "snack", foodId: kitchen.rice, gramsByPerson: { [kitchen.anna]: 50 } });
    expect(await stock()).toEqual([950, 1000]);
    expect(await kcalOfAnna()).toBeCloseTo(175);
    await correctMeal(kitchen.home, { type: "note", id, version: 2, date: YESTERDAY, slot: "abendessen", text: "Pizzeria", eaters: [kitchen.anna] });
    expect(await stock()).toEqual([1000, 1000]);
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", type: "note", snapshot: {} });
    await correct({});
    expect(await stock()).toEqual([800, 600]);
  });

  test("that is moved to a day to come plans it again, and back it is settled again", async () => {
    await correct({ date: TOMORROW });
    expect(await storedMeal(id)).toMatchObject({ status: "planned", snapshot: null, date: TOMORROW });
    expect(await stock()).toEqual([1000, 1000]);
    await correct({ date: YESTERDAY });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked" });
    expect(await stock()).toEqual([800, 600]);
  });

  test("that is moved to another past day counts as of that day", async () => {
    clock(addDays(TODAY, 2), "12:00");
    await correct({ date: TODAY, slot: "mittagessen" });
    expect(await since(id)).toEqual(Array(2).fill(timeInZurich(TODAY, "14:00")));
  });

  test("that is moved to another time of a past day counts as of its usual end", async () => {
    clock(TOMORROW, "12:00");
    const lunch = await saveMeal(kitchen.home, dinner({ date: TODAY, slot: "mittagessen" }));
    await getWeek(kitchen.home, TODAY);
    await correctMeal(kitchen.home, { ...dinner({ date: TODAY }), id: lunch, version: 1 });
    expect(await since(lunch)).toEqual(Array(2).fill(timeInZurich(TODAY, "21:00")));
  });

  test("that was cooked ahead stays cooked, unless it moves to a later day", async () => {
    await recordChange(kitchen.home, { reason: "check", foodId: kitchen.rice, grams: 1000 });
    id = await saveMeal(kitchen.home, dinner({ date: TOMORROW, servingsToCook: 4 }));
    await mark(kitchen.home, id, "cooked");
    expect(await gramsOf(kitchen.home, kitchen.rice)).toBe(600);
    clock(TODAY, "13:00");
    await correct({ date: TOMORROW, servingsToCook: 5 });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked" });
    expect(await gramsOf(kitchen.home, kitchen.rice)).toBe(500);
    await correct({ date: TODAY, servingsToCook: 5 });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", date: TODAY });
    expect(await since(id)).toEqual(Array(2).fill(timeInZurich(TODAY, "12:00")));
    await correct({ date: TOMORROW, servingsToCook: 5 });
    expect(await storedMeal(id)).toMatchObject({ status: "planned", snapshot: null });
    expect(await gramsOf(kitchen.home, kitchen.rice)).toBe(1000);
  });

  test("that is moved from a past day to today is planned again", async () => {
    await correct({ date: TODAY });
    expect(await storedMeal(id)).toMatchObject({ status: "planned", snapshot: null, cookedAt: null });
    expect(await stock()).toEqual([1000, 1000]);
  });

  test("that is moved to a later past day counts as of the end of that one", async () => {
    await mark(kitchen.home, id, "planned");
    clock(YESTERDAY, "18:30");
    await mark(kitchen.home, id, "cooked");
    clock(addDays(TODAY, 2), "12:00");
    await correct({ date: TODAY });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked" });
    expect(await since(id)).toEqual(Array(2).fill(timeInZurich(TODAY, "21:00")));
    // From then on, the moment before counts no more.
    await correct({ date: TODAY, slot: "mittagessen" });
    expect(await since(id)).toEqual(Array(2).fill(timeInZurich(TODAY, "14:00")));
  });

  test("that took nothing off the stock keeps the moment in which it was cooked", async () => {
    await setTracking(kitchen.home, kitchen.chicken, "simple");
    const snack = { type: "food", date: TODAY, slot: "abendessen", gramsByPerson: { [kitchen.anna]: 200 } } as const;
    id = await saveMeal(kitchen.home, { ...snack, foodId: kitchen.chicken });
    clock(TODAY, "18:00");
    await mark(kitchen.home, id, "cooked");
    clock(TODAY, "19:00");
    await recordChange(kitchen.home, { reason: "check", foodId: kitchen.rice, grams: 600 });
    clock(TODAY, "20:00");
    await correctMeal(kitchen.home, { ...snack, foodId: kitchen.rice, id, version: await versionOf(id) });
    expect(await gramsOf(kitchen.home, kitchen.rice)).toBe(600);
    expect(await since(id)).toEqual([timeInZurich(TODAY, "18:00")]);
  });

  test("that somebody marked as cooked today stays cooked, and since the same moment", async () => {
    id = await saveMeal(kitchen.home, dinner({ date: TODAY }));
    clock(TODAY, "18:30");
    await mark(kitchen.home, id, "cooked");
    // The look into the cupboard has seen that the food is gone.
    clock(TODAY, "19:00");
    await recordChange(kitchen.home, { reason: "check", foodId: kitchen.rice, grams: 600 });
    clock(TODAY, "20:00");
    await correct({ date: TODAY, servingsToCook: 3 });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", servingsToCook: 3 });
    expect(await stock()).toEqual([600, 0]);
  });

  test("that was skipped plans it again today, and settles it on a past day", async () => {
    await mark(kitchen.home, id, "skipped");
    await correct();
    expect([await storedMeal(id), await stock()]).toMatchObject([{ status: "cooked" }, [800, 600]]);
    const today = await saveMeal(kitchen.home, dinner({ date: TODAY }));
    await mark(kitchen.home, today, "skipped");
    await correctMeal(kitchen.home, { ...dinner({ date: TODAY }), id: today, version: await versionOf(today) });
    expect([await storedMeal(today), await stock()]).toMatchObject([{ status: "planned" }, [800, 600]]);
  });

  test("that nobody has settled yet does the same", async () => {
    await mark(kitchen.home, id, "planned");
    await correct({ servingsToCook: 4 });
    expect([await storedMeal(id), await stock()]).toMatchObject([{ status: "cooked" }, [600, 200]]);
  });
});

describe("a correction of only the day or the slot", () => {
  /** Twice as much of everything, and other values for the rice. */
  const changeRecipe = async () => {
    for (const { grams: amount, ...line } of (await getRecipe(kitchen.home, kitchen.dish)).ingredients) {
      await saveIngredient(kitchen.home, kitchen.dish, { ...line, quantity: { min: amount! * 2, max: amount! * 2 } });
    }
    await db.update(food).set({ kcal: 700 }).where(eq(food.id, kitchen.rice));
  };
  const amounts = async (mealId = id) =>
    (await ledgerOf(kitchen.home)).filter((row) => row.mealId === mealId && !row.voidedAt).map(({ grams: amount }) => amount).sort();

  test("keeps what was used and eaten, though the recipe has changed", async () => {
    await changeRecipe();
    await correct({ slot: "mittagessen" });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", slot: "mittagessen", version: 2 });
    expect([await kcalOfAnna(), await stock(), await amounts()]).toEqual([expect.closeTo(570), [800, 600], [-200, -400]]);
    expect(await since(id)).toEqual(Array(2).fill(timeInZurich(YESTERDAY, "14:00")));
    await correct({ date: addDays(YESTERDAY, -1) });
    // That was before the check.
    expect([await kcalOfAnna(), await stock()]).toEqual([expect.closeTo(570), [1000, 1000]]);
    await correct({});
    expect([await kcalOfAnna(), await stock()]).toEqual([expect.closeTo(570), [800, 600]]);
    // Every other correction follows the recipe of now.
    await correct({ guests: 1 });
    expect(await stock()).toEqual([600, 200]);
  });

  test("writes nothing if the meal has not even moved", async () => {
    const { ledger } = await everything();
    await correct();
    expect((await everything()).ledger).toEqual(ledger);
  });

  test("keeps a single food, a leftover, and what was eaten of a dish", async () => {
    await correct({ servingsToCook: 4 });
    const eaten = await saveMeal(kitchen.home, leftover(YESTERDAY));
    const snack = { type: "food", date: YESTERDAY, foodId: kitchen.rice, gramsByPerson: { [kitchen.anna]: 50 } } as const;
    const single = await saveMeal(kitchen.home, { ...snack, slot: "snack" });
    await getWeek(kitchen.home, TODAY);
    const before = await Promise.all([eaten, single].map(kcalOfAnna));
    await changeRecipe();
    await correct({ servingsToCook: 4, slot: "fruehstueck" });
    await correctMeal(kitchen.home, { ...leftover(YESTERDAY), slot: "snack", id: eaten, version: 1 });
    await correctMeal(kitchen.home, { ...snack, slot: "abendessen", id: single, version: 1 });
    expect(await Promise.all([eaten, single].map(kcalOfAnna))).toEqual(before);
    expect(await amounts(single)).toEqual([-50]);
    // Half as much of the same pot, whatever the recipe says by now.
    await correctMeal(kitchen.home, { ...leftover(YESTERDAY, 1000), id: eaten, version: 2 });
    await correctMeal(kitchen.home, { ...snack, slot: "snack", gramsByPerson: { [kitchen.anna]: 100 }, id: single, version: 2 });
    expect(await Promise.all([eaten, single].map(kcalOfAnna))).toEqual([expect.closeTo(228), expect.closeTo(700)]);
  });

  test("is not one if an eaten leftover comes from another dish", async () => {
    await correct({ servingsToCook: 4 });
    const other = await saveMeal(kitchen.home, dinner({ servingsToCook: 4, recipeId: await newDish(kitchen.home, [grams(100, kitchen.rice)]) }));
    const eaten = await saveMeal(kitchen.home, leftover(YESTERDAY));
    await getWeek(kitchen.home, TODAY);
    expect(await kcalOfAnna(eaten)).toBeCloseTo(456);
    await correctMeal(kitchen.home, { ...leftover(YESTERDAY), sourceMealId: other, id: eaten, version: 1 } as MealInput & { id: string; version: number });
    expect(await kcalOfAnna(eaten)).toBeCloseTo(140);
  });

  test("keeps the shares of a dish that is cooked today, whatever the goals are now", async () => {
    id = await saveMeal(kitchen.home, dinner({ date: TODAY }));
    await mark(kitchen.home, id, "cooked");
    await db.update(person).set({ goalKcal: 9000 }).where(eq(person.id, kitchen.anna));
    await db.update(person).set({ goalKcal: 1000 }).where(eq(person.id, kitchen.beat));
    await correct({ date: TODAY, slot: "mittagessen" });
    expect(await sharesOf(id)).toEqual({ [kitchen.anna]: 5000, [kitchen.beat]: 5000 });
    await correct({ date: TOMORROW });
    expect(await sharesOf(id)).toEqual({ [kitchen.anna]: 9000, [kitchen.beat]: 1000 });
  });
});

describe("a dish with leftovers", () => {
  beforeEach(async () => {
    await correct({ servingsToCook: 4 });
  });

  test("changes the figures of what was eaten of it, too", async () => {
    const eaten = await saveMeal(kitchen.home, leftover(TODAY));
    clock(TOMORROW, "08:00");
    await getWeek(kitchen.home, TODAY);
    expect(await kcalOfAnna(eaten)).toBeCloseTo(456);
    const planned = await saveMeal(kitchen.home, leftover(TOMORROW, 100));
    const other = await newDish(kitchen.home, [grams(100, kitchen.rice)]);
    await correct({ servingsToCook: 4, recipeId: other });
    expect(await kcalOfAnna(eaten)).toBeCloseTo(140);
    expect(await storedMeal(eaten)).toMatchObject({ status: "cooked", version: 2 });
    expect(await storedMeal(planned)).toMatchObject({ status: "planned", snapshot: null, version: 2 });
    expect(await stock()).toEqual([800, 1000]);
  });

  test("leaves them as many servings, and what was eaten of it with its figures", async () => {
    const eaten = await saveMeal(kitchen.home, leftover(YESTERDAY, 2500));
    await getWeek(kitchen.home, TODAY);
    const planned = await saveMeal(kitchen.home, leftover(TOMORROW, 1250));
    const before = await kcalOfAnna(eaten);
    await correct({ servingsToCook: 5 });
    expect([await sharesOf(eaten), await sharesOf(planned)]).toEqual([{ [kitchen.anna]: 2000 }, { [kitchen.anna]: 1000 }]);
    expect(await storedMeal(eaten)).toMatchObject({ status: "cooked", version: 2 });
    expect(await storedMeal(planned)).toMatchObject({ status: "planned", version: 2 });
    expect(await kcalOfAnna(eaten)).toBe(before);
    expect(await stock()).toEqual([500, 0]);
  });

  test("is refused what would take them away, and then nothing changes", async () => {
    await saveMeal(kitchen.home, leftover(TODAY, 4000));
    const before = await everything();
    const refused: [() => Promise<unknown>, new (...args: never[]) => Error][] = [
      [() => correct({ servingsToCook: 2 }), NotEnoughLeftError],
      [() => correct({ servingsToCook: 4, date: TOMORROW }), LeftoverTooEarlyError],
      [() => correctMeal(kitchen.home, { type: "note", id, version: 2, date: YESTERDAY, slot: "snack", text: "Nichts", eaters: [] }), HasLeftoversError],
    ];
    for (const [work, error] of refused) await expect(work()).rejects.toThrow(error);
    expect(await everything()).toEqual(before);
  });

  test("lets an eaten leftover itself be corrected", async () => {
    const eaten = await saveMeal(kitchen.home, leftover(YESTERDAY));
    await getWeek(kitchen.home, TODAY);
    await correctMeal(kitchen.home, { ...leftover(YESTERDAY, 4000), id: eaten, version: 1 });
    expect(await storedMeal(eaten)).toMatchObject({ status: "cooked" });
    expect(await kcalOfAnna(eaten)).toBeCloseTo(912);
    expect(await stock()).toEqual([600, 200]);
  });
});

describe("nothing changes", () => {
  test("with a stale version, a wrong input or a meal of somebody else", async () => {
    const before = await everything();
    await expect(correct({ servingsToCook: 4 }, 2)).rejects.toThrow(ConflictError);
    await expect(correct({ servingsToCook: 0 })).rejects.toThrow(ZodError);
    await expect(correctMeal(kitchen.home, dinner() as never)).rejects.toThrow(ZodError);
    const neighbours = await newHousehold("Nora");
    const theirs = { ...dinner({ eaters: [neighbours.personId] }), id, version: 1 };
    await expect(correctMeal(neighbours, theirs)).rejects.toThrow(NotFoundError);
    expect(await everything()).toEqual(before);
  });

  test("if it cannot be settled again", async () => {
    const before = await everything();
    await db.execute(sql`alter table stock_change add constraint broken check (grams > -300) not valid`);
    try {
      await expect(correct({ servingsToCook: 4 })).rejects.toMatchObject({ constraint: "broken" });
    } finally {
      await db.execute(sql`alter table stock_change drop constraint broken`);
    }
    expect(await everything()).toEqual(before);
  });
});

test("two people correcting it at once: the second is told", async () => {
  let results: Promise<unknown>[] = [];
  await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
    results = [outcome(correct({ servingsToCook: 4 })), outcome(correct({ servingsToCook: 3 }))];
    await waiting(2);
  });
  const answers = await Promise.all(results);
  expect(answers.filter((answer) => answer === "done")).toHaveLength(1);
  expect(answers.filter((answer) => answer instanceof ConflictError)).toHaveLength(1);
});

test("correcting and deleting at once leave one of the two", async () => {
  const before = await getStock(kitchen.home);
  let results: Promise<unknown>[] = [];
  await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
    results = [outcome(deleteMeal(kitchen.home, id, { version: 1, withLeftovers: false }))];
    await waiting(1);
    results.push(outcome(correct({ servingsToCook: 4 })));
    await waiting(2);
  });
  expect(await Promise.all(results)).toEqual(["done", expect.any(NotFoundError)]);
  expect(await getStock(kitchen.home)).toEqual(before);
  expect(await db.select().from(plannedMeal).where(eq(plannedMeal.id, id))).toEqual([]);
});

describe("a past dish of two", () => {
  const goal = (id: string, goalKcal: number) => db.update(person).set({ goalKcal }).where(eq(person.id, id));
  const stored = async () => ({ shares: await sharesOf(id), leftoverShare: (await storedMeal(id))!.leftoverShare });
  let leave: () => Promise<unknown>;

  /** Anna has eaten twice as much as Beat. */
  beforeEach(async () => {
    const { home, anna, beat } = kitchen;
    leave = () =>
      db.transaction(async (tx) => {
        await tx.update(person).set({ removedAt: new Date() }).where(eq(person.id, beat));
        await leaveMeals(tx, home.householdId, beat);
      });
    await goal(anna, 2000);
    await goal(beat, 1000);
    await mark(home, id, "planned");
    await correct({ servingsToCook: 3, eaters: [anna] });
    await correct({ servingsToCook: 2 });
    expect(await stored()).toEqual({ shares: { [anna]: 6667, [beat]: 3333 }, leftoverShare: 0 });
  });

  test("keeps a person who was removed since, but only on past days", async () => {
    const { home, anna, beat } = kitchen;
    await leave();
    const before = await everything();
    for (const date of [TODAY, TOMORROW]) await expect(correct({ date }), date).rejects.toThrow(NotFoundError);
    await mark(home, id, "planned");
    const planned = await everything();
    for (const date of [TODAY, TOMORROW]) await expect(saveMeal(home, { ...dinner({ date }), id, version: await versionOf(id) }), date).rejects.toThrow(NotFoundError);
    expect([planned.meals.length, await everything()]).toEqual([before.meals.length, planned]);
    await correct({ date: addDays(YESTERDAY, -1) });
    expect(Object.keys(await sharesOf(id)).sort()).toEqual([anna, beat].sort());
    // Without them it can move on.
    await correct({ date: TOMORROW, eaters: [anna], servingsToCook: 1 });
    expect(await stored()).toMatchObject({ shares: { [anna]: 10_000 } });
    // Whoever did not eat it cannot be added any more, on no day.
    await expect(correct({})).rejects.toThrow(NotFoundError);
  });

  test("keeps who ate how much of it relative to the others when the amount changes", async () => {
    const { anna, beat } = kitchen;
    await goal(beat, 5000);
    await leave();
    await correct({ servingsToCook: 3 });
    expect(await stored()).toEqual({ shares: { [anna]: 4445, [beat]: 2222 }, leftoverShare: 3333 });
    await correct({ servingsToCook: 1 });
    expect(await stored()).toEqual({ shares: { [anna]: 6667, [beat]: 3333 }, leftoverShare: 0 });
    const other = await newDish(kitchen.home, [grams(100, kitchen.rice)]);
    await correct({ servingsToCook: 5, recipeId: other });
    expect(await stored()).toEqual({ shares: { [anna]: 2667, [beat]: 1333 }, leftoverShare: 6000 });
  });

  test("is split anew by the goals of today with other people, or on a day to come", async () => {
    const { home, anna, beat } = kitchen;
    await goal(beat, 3000);
    await correct({ guests: 1, servingsToCook: 3 });
    expect(await sharesOf(id)).toEqual({ [anna]: 2667, [beat]: 4000 });
    await goal(beat, 6000);
    await correct({});
    expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 7500 });
    await goal(beat, 2000);
    await correct({ date: TOMORROW });
    expect(await sharesOf(id)).toEqual({ [anna]: 5000, [beat]: 5000 });
    const cleo = await newPerson(home, "Cleo", 4000);
    await correct({ eaters: [anna, cleo] });
    expect(await sharesOf(id)).toEqual({ [anna]: 3333, [cleo]: 6667 });
  });

  test("that nobody ate can still be corrected", async () => {
    await correct({ eaters: [] });
    await correct({ eaters: [], servingsToCook: 5 });
    expect(await stored()).toEqual({ shares: {}, leftoverShare: 10_000 });
  });

  test("that was split by hand stays as somebody has split it, until they want the goals again", async () => {
    const { anna, beat } = kitchen;
    const manualShares = { shares: { [anna]: 1000, [beat]: 6000 }, guestShare: 0, leftoverShare: 3000 };
    await correct({ manualShares });
    await goal(anna, 9000);
    await correct({ manualShares, servingsToCook: 5 });
    expect(await stored()).toEqual({ shares: manualShares.shares, leftoverShare: 3000 });
    await correct({});
    expect(await sharesOf(id)).toEqual({ [anna]: 9000, [beat]: 1000 });
  });
});

test.each(["first", "second"])("correcting a meal into the %s of two foods does not block settling", async (wanted) => {
  const { home, anna, rice, chicken } = kitchen;
  const [first, second] = [rice, chicken].sort() as [string, string];
  const [before, after] = wanted === "first" ? [second, first] : [first, second];
  const snack = (foodId: string): MealInput => ({ type: "food", date: TODAY, slot: "snack", foodId, gramsByPerson: { [anna]: 50 } });
  const own = await saveMeal(home, snack(before));
  await mark(home, own, "cooked");
  await mark(home, id, "planned");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  let results: Promise<unknown>[] = [];
  // Settling gets the first food as soon as it is free, and then needs the second.
  await whileLocked(sql`select 1 from food_pref where food_id = ${first} for update`, async (waiting) => {
    results = [outcome(settlePastMeals(home))];
    await waiting(1);
    results.push(outcome(correctMeal(home, { ...snack(after), id: own, version: 2 })));
    await waiting(2);
  });
  expect(await Promise.all(results)).toEqual(["done", "done"]);
  expect(log).not.toHaveBeenCalled();
  log.mockRestore();
  expect(await storedMeal(id)).toMatchObject({ status: "cooked" });
});
