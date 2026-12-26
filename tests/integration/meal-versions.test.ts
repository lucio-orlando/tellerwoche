import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { addDays, timeInZurich } from "@/domain/dates";
import { correctMeal, saveNewMeal } from "@/server/correct-meal";
import { ConflictError, NotFoundError } from "@/server/errors";
import type { MealInput } from "@/server/meal-input";
import { setMealStatus } from "@/server/meal-status";
import { deleteMeal, NotEnoughLeftError, saveMeal } from "@/server/plan";
import { getRecipe, saveIngredient } from "@/server/recipes";
import { recordChange, setTracking } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";
import { mealOf, newHousehold, newPerson, outcome, sharesOf } from "./plan-helpers";
import { clock, gramsOf, newKitchen, storedMeal } from "./stock-helpers";

// A Wednesday
const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW] = [addDays(TODAY, -1), addDays(TODAY, 1)];

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  kitchen = await newKitchen();
  return () => void vi.useRealTimers();
});

const dinner = (more = {}): MealInput => ({
  type: "recipe", date: TODAY, slot: "abendessen", recipeId: kitchen.dish, eaters: [kitchen.anna, kitchen.beat], guests: 0, servingsToCook: 2, ...more,
});
const status = (id: string, wanted: "planned" | "cooked" | "skipped", version: number) =>
  setMealStatus(kitchen.home, id, wanted, { version, removeLeftovers: false });

describe("marking a meal", () => {
  test("is refused if it has become another one since", async () => {
    const id = await saveMeal(kitchen.home, dinner());
    await saveMeal(kitchen.home, { ...dinner({ guests: 1 }), id, version: 1 });
    for (const wanted of ["cooked", "skipped"] as const) await expect(status(id, wanted, 1)).rejects.toThrow(ConflictError);
    expect(await storedMeal(id)).toMatchObject({ status: "planned", version: 2 });
    expect(await status(id, "skipped", 2)).toMatchObject({ version: 3 });
    expect(await storedMeal(id)).toMatchObject({ status: "skipped", version: 3 });
  });

  test("is a change that others have to have seen", async () => {
    const id = await saveMeal(kitchen.home, dinner());
    await status(id, "skipped", 1);
    await expect(correctMeal(kitchen.home, { ...dinner({ guests: 1 }), id, version: 1 })).rejects.toThrow(ConflictError);
    await expect(deleteMeal(kitchen.home, id, { version: 1, withLeftovers: false })).rejects.toThrow(ConflictError);
    await expect(status(id, "cooked", 1)).rejects.toThrow(ConflictError);
    expect(await storedMeal(id)).toMatchObject({ status: "skipped", guests: 0 });
  });

  test("that is what somebody wants already changes nothing, and tells nothing about other changes", async () => {
    const id = await saveMeal(kitchen.home, dinner());
    await status(id, "cooked", 1);
    await correctMeal(kitchen.home, { ...dinner({ guests: 1 }), id, version: 2 });
    // The version stays the one that was seen, so saving still ends in a conflict.
    expect(await status(id, "cooked", 1)).toEqual({ version: 1 });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", version: 3, guests: 1 });
  });

  test("while somebody else changes it: the second is told", async () => {
    const id = await saveMeal(kitchen.home, dinner());
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(saveMeal(kitchen.home, { ...dinner({ guests: 2 }), id, version: 1 }))];
      await waiting(1);
      results.push(outcome(status(id, "skipped", 1)));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", expect.any(ConflictError)]);
    expect(await storedMeal(id)).toMatchObject({ status: "planned", guests: 2 });
  });
});

describe("the same change of a meal once more, after a lost answer", () => {
  test.each<[string, () => MealInput, () => MealInput]>([
    ["a dish", () => dinner(), () => dinner({ guests: 1, servingsToCook: 3, date: TOMORROW })],
    [
      "a dish that is split by hand", () => dinner(),
      () => dinner({ manualShares: { shares: { [kitchen.anna]: 6000, [kitchen.beat]: 4000 }, guestShare: 0, leftoverShare: 0 } }),
    ],
    [
      "a note", () => ({ type: "note", date: TODAY, slot: "snack", text: "Fondue", eaters: [kitchen.anna] }),
      () => ({ type: "note", date: TODAY, slot: "snack", text: "Raclette", eaters: [kitchen.anna] }),
    ],
    [
      "a note for somebody else", () => ({ type: "note", date: TODAY, slot: "snack", text: "Fondue", eaters: [kitchen.beat] }),
      () => ({ type: "note", date: TODAY, slot: "snack", text: "Fondue", eaters: [kitchen.anna] }),
    ],
  ])("is saved already: %s", async (_name, before, after) => {
    const id = await saveMeal(kitchen.home, before());
    const save = (meal = after()) => correctMeal(kitchen.home, { ...meal, id, version: 1 } as MealInput & { id: string; version: number });
    await save();
    await save();
    expect(await storedMeal(id)).toMatchObject({ version: 2 });
    for (const other of [{ ...after(), slot: "fruehstueck" } as MealInput, { ...after(), date: YESTERDAY }, before()]) {
      await expect(save(other), JSON.stringify(other)).rejects.toThrow(ConflictError);
    }
    // Somebody has skipped it since. Then it is no longer what was sent.
    await status(id, "skipped", 2);
    await expect(save()).rejects.toThrow(ConflictError);
  });
});

describe("a new meal with an ID from the browser", () => {
  const newId = "0b0c6d5e-6f3a-4b7e-9d43-1f2a3b4c5d6e";
  const first = (input: MealInput = dinner()) => saveNewMeal(kitchen.home, input, { newId, isAgain: false });
  const again = (input: MealInput = dinner()) => saveNewMeal(kitchen.home, input, { newId, isAgain: true });
  const all = () => db.select().from(plannedMeal);

  test("is planned under it", async () => {
    await first();
    expect(await all()).toMatchObject([{ id: newId, version: 1, guests: 0 }]);
  });

  test("is there once if it is saved again, with what was changed meanwhile", async () => {
    await first();
    await again(dinner({ guests: 1, servingsToCook: 3, date: TOMORROW }));
    expect(await all()).toMatchObject([{ id: newId, version: 2, guests: 1, date: TOMORROW }]);
  });

  test("is planned by the second try if the first never arrived", async () => {
    await again();
    expect(await all()).toMatchObject([{ id: newId, version: 1 }]);
  });

  test("keeps what was saved later if the first try arrives last", async () => {
    await again(dinner({ guests: 1 }));
    await expect(first()).rejects.toThrow(ConflictError);
    expect(await all()).toMatchObject([{ guests: 1, version: 1 }]);
  });

  test("is not overwritten if somebody else has changed it since", async () => {
    await first();
    await saveMeal(kitchen.home, { ...dinner({ guests: 5 }), id: newId, version: 1 });
    await expect(again()).rejects.toThrow(ConflictError);
    expect(await all()).toMatchObject([{ guests: 5 }]);
  });

  test("of a past day is changed although it counts as cooked by then", async () => {
    await first(dinner({ date: YESTERDAY }));
    await mealOf(kitchen.home, newId, YESTERDAY);
    expect(await storedMeal(newId)).toMatchObject({ status: "cooked" });
    await again(dinner({ date: YESTERDAY, servingsToCook: 4 }));
    expect(await all()).toMatchObject([{ status: "cooked", servingsToCook: 4 }]);
  });

  test("can become something else before the second try, also a leftover", async () => {
    const source = await saveMeal(kitchen.home, dinner({ servingsToCook: 4 }));
    const rest: MealInput = { type: "leftover", date: TOMORROW, slot: "mittagessen", sourceMealId: source, shares: { [kitchen.anna]: 5000 } };
    await first();
    await again(rest);
    expect(await all()).toHaveLength(2);
    expect(await storedMeal(newId)).toMatchObject({ type: "leftover" });
    await again({ type: "note", date: TODAY, slot: "snack", text: "Fondue", eaters: [] });
    expect(await storedMeal(newId)).toMatchObject({ type: "note" });
    expect(await mealOf(kitchen.home, source, TODAY)).toMatchObject({ leftoverTaken: 0 });
  });

  test("that is a leftover does not stand in its own way", async () => {
    const source = await saveMeal(kitchen.home, dinner({ servingsToCook: 4 }));
    const rest = (share: number): MealInput => ({ type: "leftover", date: TOMORROW, slot: "mittagessen", sourceMealId: source, shares: { [kitchen.anna]: share } });
    await first(rest(5000));
    await again(rest(4000));
    expect(await all()).toHaveLength(2);
    expect(await mealOf(kitchen.home, source, TODAY)).toMatchObject({ leftoverTaken: 4000 });
    let results: Promise<unknown>[] = [];
    await db.delete(plannedMeal).where(eq(plannedMeal.id, newId));
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(first(rest(5000)))];
      await waiting(1);
      results.push(outcome(again(rest(3000))));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await mealOf(kitchen.home, source, TODAY)).toMatchObject({ leftoverTaken: 3000 });
  });

  test("belongs to whoever has it", async () => {
    const neighbours = await newHousehold("Nora");
    const theirs = dinner({ eaters: [neighbours.personId] });
    await first();
    const before = await storedMeal(newId);
    const note: MealInput = { ...theirs, type: "note", text: "Fondue", eaters: [] } as MealInput;
    for (const isAgain of [false, true]) await expect(saveNewMeal(neighbours, note, { newId, isAgain })).rejects.toThrow(NotFoundError);
    expect(await storedMeal(newId)).toEqual(before);
    expect(await all()).toHaveLength(1);
  });

  test("is checked like every other one", async () => {
    await expect(saveNewMeal(kitchen.home, dinner(), { newId: "x", isAgain: false })).rejects.toThrow(ZodError);
    await expect(first(dinner({ servingsToCook: 0 }))).rejects.toThrow(ZodError);
    const source = await saveMeal(kitchen.home, dinner({ servingsToCook: 3 }));
    const rest: MealInput = { type: "leftover", date: TODAY, slot: "abendessen", sourceMealId: source, shares: { [kitchen.anna]: 5000 } };
    await expect(first(rest)).rejects.toThrow(NotEnoughLeftError);
    expect(await all()).toHaveLength(1);
  });

  test("sent twice at the same moment is there once", async () => {
    let results: Promise<unknown>[] = [];
    // Both have looked for the meal before one of them has written it.
    await whileLocked(sql`select 1 from person for update`, async (waiting) => {
      results = [outcome(first()), outcome(again(dinner({ guests: 1 })))];
      await waiting(2);
    });
    const answers = await Promise.all(results);
    expect(answers[1]).toBe("done");
    expect(await all()).toMatchObject([{ id: newId, guests: 1 }]);
  });
});

describe("what was cooked", () => {
  let id: string;
  beforeEach(async () => {
    await recordChange(kitchen.home, { reason: "check", foodId: kitchen.rice, grams: 1000 });
    id = await saveMeal(kitchen.home, dinner({ servingsToCook: 3 }));
    await status(id, "cooked", 1);
  });

  test("stays the same for fewer people, and so does the stock", async () => {
    const { home, anna } = kitchen;
    expect(await gramsOf(home, kitchen.rice)).toBe(700);
    await correctMeal(home, { ...dinner({ servingsToCook: 3, eaters: [anna] }), id, version: 2 });
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", servingsToCook: 3, leftoverShare: 6667 });
    expect(await gramsOf(home, kitchen.rice)).toBe(700);
  });

  test("is shared by more people without touching the planned leftover", async () => {
    const { home, anna, beat } = kitchen;
    await saveMeal(home, { type: "leftover", date: TOMORROW, slot: "mittagessen", sourceMealId: id, shares: { [anna]: 3333 } });
    const cleo = await newPerson(home, "Cleo");
    const three = dinner({ servingsToCook: 3, eaters: [anna, beat, cleo] });
    await correctMeal(home, { ...three, id, version: 2 });
    expect(await storedMeal(id)).toMatchObject({ servingsToCook: 3, leftoverShare: 3333 });
    expect(Object.values(await sharesOf(id)).sort()).toEqual([2222, 2222, 2223]);
  });

  test("cannot be eaten if all of it is planned for another day", async () => {
    const { home, anna, beat } = kitchen;
    await correctMeal(home, { ...dinner({ servingsToCook: 3, eaters: [] }), id, version: 2 });
    await saveMeal(home, { type: "leftover", date: TOMORROW, slot: "mittagessen", sourceMealId: id, shares: { [anna]: 5000, [beat]: 5000 } });
    await expect(correctMeal(home, { ...dinner({ servingsToCook: 3 }), id, version: 3 })).rejects.toThrow(NotEnoughLeftError);
  });

  test("keeps its figures in view, beside those of the recipe as it is now", async () => {
    const { home, anna, dish, rice } = kitchen;
    const seen = await mealOf(home, id, TODAY);
    expect(seen).toMatchObject({ kcalPerServing: 570, asEaten: { missing: 0 }, usedStock: true });
    const [riceLine] = (await getRecipe(home, dish)).ingredients;
    await saveIngredient(home, dish, { ...riceLine!, quantity: { min: 400, max: 400 } });
    const now = await mealOf(home, id, TODAY);
    expect(now.kcalPerServing).toBeCloseTo(920);
    expect(now.asEaten!.kcal).toBeCloseTo(570);
    const food = await saveMeal(home, { type: "food", date: TODAY, slot: "snack", foodId: rice, gramsByPerson: { [anna]: 40 } });
    expect(await mealOf(home, food, TODAY)).toMatchObject({ asEaten: null, usedStock: false });
    await status(food, "cooked", 1);
    expect((await mealOf(home, food, TODAY, "food")).asEaten!.kcal).toBeCloseTo(350);
  });

  test("took nothing off the stock if nothing of it is counted there", async () => {
    const { home, rice, chicken } = kitchen;
    await status(id, "planned", 2);
    expect(await mealOf(home, id, TODAY)).toMatchObject({ usedStock: false, asEaten: null });
    for (const foodId of [rice, chicken]) await setTracking(home, foodId, "simple");
    await status(id, "cooked", 3);
    expect(await mealOf(home, id, TODAY)).toMatchObject({ status: "cooked", usedStock: false });
  });

  test("of a meal that nobody ate has no figures", async () => {
    await correctMeal(kitchen.home, { ...dinner({ eaters: [] }), id, version: 2 });
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ asEaten: null });
  });
});

test("a meal of another day that was settled in the night can be marked by whoever saw it before", async () => {
  const id = await saveMeal(kitchen.home, dinner());
  clock(TOMORROW, "08:00");
  await mealOf(kitchen.home, id, TODAY);
  await status(id, "skipped", 1);
  expect(await storedMeal(id)).toMatchObject({ status: "skipped" });
  await db.delete(plannedMeal).where(eq(plannedMeal.id, id));
  await expect(status(id, "cooked", 2)).rejects.toThrow(NotFoundError);
});
