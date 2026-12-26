import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { addDays, timeInZurich } from "@/domain/dates";
import { correctMeal } from "@/server/correct-meal";
import { ConflictError, NotFoundError } from "@/server/errors";
import { leftoversToPlan } from "@/server/meal-choices";
import type { MealInput } from "@/server/meal-input";
import { leaveMeals } from "@/server/meal-shares";
import { deleteMeal, HasLeftoversError, LeftoverTooEarlyError, NotEnoughLeftError, saveMeal } from "@/server/plan";
import { startDatabase, whileLocked } from "./auth-helpers";
import { mark, mealOf, newPerson, outcome, sharesOf } from "./plan-helpers";
import { newKitchen, storedMeal } from "./stock-helpers";

// A Wednesday
const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW, LATER] = [addDays(TODAY, -1), addDays(TODAY, 1), addDays(TODAY, 2)];

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;
let id: string;
let rest: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());

type Change = { date?: string; servingsToCook?: number; eaters?: string[]; manualShares?: Extract<MealInput, { type: "recipe" }>["manualShares"] };
const dinner = (more: Change = {}): MealInput => ({
  type: "recipe", date: TODAY, slot: "abendessen", recipeId: kitchen.dish, eaters: [kitchen.anna, kitchen.beat], guests: 0, servingsToCook: 4, ...more,
});
const leftover = (share = 5000, date = TOMORROW): MealInput => ({
  type: "leftover", date, slot: "mittagessen", sourceMealId: id, shares: { [kitchen.anna]: share },
});
const versionOf = async (mealId: string) => (await storedMeal(mealId))!.version;
const change = async (more: Change) => saveMeal(kitchen.home, { ...dinner(more), id, version: await versionOf(id) });
const correctRest = async (input: MealInput) => correctMeal(kitchen.home, { ...input, id: rest, version: await versionOf(rest) });
const offered = async () => (await leftoversToPlan(kitchen.home, TOMORROW)).map(({ available }) => available);

/** Four servings for two, and the other two are for Anna tomorrow, who does not eat them after all. */
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  kitchen = await newKitchen();
  id = await saveMeal(kitchen.home, dinner());
  rest = await saveMeal(kitchen.home, leftover());
  await mark(kitchen.home, rest, "skipped");
  return () => void vi.useRealTimers();
});

describe("a skipped leftover", () => {
  test("gives its share back, and is still there to be seen", async () => {
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 0, leftovers: [{ mealId: rest }] });
    expect(await offered()).toEqual([5000]);
    expect(await sharesOf(rest)).toEqual({ [kitchen.anna]: 5000 });
    await saveMeal(kitchen.home, leftover(5000, LATER));
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverTaken: 5000 });
    expect(await offered()).toEqual([]);
  });

  test.each(["planned", "cooked"] as const)("counts again as soon as it is %s", async (status) => {
    await mark(kitchen.home, rest, status);
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 5000 });
    expect(await storedMeal(rest)).toMatchObject({ status });
    expect(await offered()).toEqual([]);
  });

  test.each(["planned", "cooked"] as const)("cannot be %s if it is planned for somebody else meanwhile", async (status) => {
    await saveMeal(kitchen.home, leftover(2000, LATER));
    await expect(mark(kitchen.home, rest, status)).rejects.toThrow(NotEnoughLeftError);
    expect(await storedMeal(rest)).toMatchObject({ status: "skipped" });
    // As much as is there is fine.
    await correctRest(leftover(3000));
    expect(await storedMeal(rest)).toMatchObject({ status: "planned" });
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 5000 });
  });

  test("is checked again when it is corrected", async () => {
    await saveMeal(kitchen.home, leftover(2000, LATER));
    await expect(correctRest(leftover())).rejects.toThrow(NotEnoughLeftError);
    expect(await storedMeal(rest)).toMatchObject({ status: "skipped" });
  });

  test("does not hold on to anything: less can be cooked, and more people can eat", async () => {
    await change({ servingsToCook: 2 });
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverShare: 0, leftoverTaken: 0 });
    await expect(mark(kitchen.home, rest, "planned")).rejects.toThrow(NotEnoughLeftError);
    await change({ servingsToCook: 1 });
    // Its two servings are more than all of it now, but not more than can be stored.
    expect(await sharesOf(rest)).toEqual({ [kitchen.anna]: 10_000 });
  });

  test("keeps its servings while another amount is cooked", async () => {
    await change({ servingsToCook: 8 });
    expect(await sharesOf(rest)).toEqual({ [kitchen.anna]: 2500 });
    await mark(kitchen.home, rest, "planned");
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverShare: 7500, leftoverTaken: 2500 });
  });

  test("does not count towards the servings of those that are planned", async () => {
    const other = await saveMeal(kitchen.home, leftover(3333, LATER));
    await change({ servingsToCook: 7 });
    expect(await sharesOf(other)).toEqual({ [kitchen.anna]: 1905 });
    expect(await mealOf(kitchen.home, id, TODAY)).toMatchObject({ leftoverTaken: 1905 });
  });

  test("lets the dish move behind it, but then cannot come before the dish", async () => {
    await change({ date: LATER });
    for (const status of ["planned", "cooked"] as const) await expect(mark(kitchen.home, rest, status)).rejects.toThrow(LeftoverTooEarlyError);
    await expect(correctRest(leftover())).rejects.toThrow(LeftoverTooEarlyError);
    await correctRest(leftover(5000, LATER));
    expect(await storedMeal(rest)).toMatchObject({ status: "planned", date: LATER });
  });

  test("goes with its dish, and only if that is wanted", async () => {
    const version = await versionOf(id);
    await expect(deleteMeal(kitchen.home, id, { version, withLeftovers: false })).rejects.toThrow(HasLeftoversError);
    await expect(mark(kitchen.home, id, "skipped")).rejects.toThrow(HasLeftoversError);
    await expect(
      correctMeal(kitchen.home, { type: "note", id, version, date: TODAY, slot: "snack", text: "Nichts", eaters: [] }),
    ).rejects.toThrow(HasLeftoversError);
    await deleteMeal(kitchen.home, id, { version, withLeftovers: true });
    expect(await db.select().from(plannedMeal)).toEqual([]);
  });

  test("comes back although the dish was divided again and is one point off", async () => {
    const { home, anna, beat } = kitchen;
    // Three servings, one for each of them and one for tomorrow.
    await deleteMeal(home, rest, { version: await versionOf(rest), withLeftovers: false });
    await change({ servingsToCook: 3 });
    const third = (await storedMeal(id))!.leftoverShare!;
    rest = await saveMeal(home, leftover(third));
    await mark(home, rest, "skipped");
    await db.update(mealShare).set({ share: third + 1 }).where(eq(mealShare.mealId, rest));
    await mark(home, rest, "planned");
    expect(await sharesOf(rest)).toEqual({ [anna]: third });
    await mark(home, rest, "skipped");
    await db.update(mealShare).set({ share: third + 1 }).where(eq(mealShare.mealId, rest));
    await correctRest(leftover(third + 1));
    expect(await sharesOf(rest)).toEqual({ [anna]: third });
    expect(Object.keys(await sharesOf(id)).sort()).toEqual([anna, beat].sort());
  });

  test("comes back without somebody who was removed meanwhile, whose part is not needed then", async () => {
    const { home, anna } = kitchen;
    const cleo = await newPerson(home, "Cleo");
    await correctRest({ ...leftover(), shares: { [anna]: 2500, [cleo]: 2500 } } as MealInput);
    await mark(home, rest, "skipped");
    await db.transaction(async (tx) => {
      await tx.update(person).set({ removedAt: new Date() }).where(eq(person.id, cleo));
      await leaveMeals(tx, home.householdId, cleo);
    });
    await saveMeal(home, leftover(2500, LATER));
    await mark(home, rest, "planned");
    expect(await sharesOf(rest)).toEqual({ [anna]: 2500 });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 5000 });
  });

  test("of a past dish counts by what was left of it", async () => {
    const past = await saveMeal(kitchen.home, dinner({ date: addDays(YESTERDAY, -1) }));
    const eaten = await saveMeal(kitchen.home, { ...leftover(5000, YESTERDAY), sourceMealId: past } as MealInput);
    await mark(kitchen.home, eaten, "skipped");
    expect((await leftoversToPlan(kitchen.home, TODAY)).find(({ mealId }) => mealId === past)).toMatchObject({ available: 5000 });
    await saveMeal(kitchen.home, { ...leftover(5000, TODAY), sourceMealId: past } as MealInput);
    await expect(mark(kitchen.home, eaten, "cooked")).rejects.toThrow(NotEnoughLeftError);
  });
});

test("skipping a leftover divides an automatic dish again that had to give way to it", async () => {
  const { home, anna, beat } = kitchen;
  await mark(home, rest, "planned");
  const cleo = await newPerson(home, "Cleo");
  await mark(home, id, "cooked");
  // Three eat what was cooked for two, and what is planned for tomorrow stays.
  await correctMeal(home, { ...dinner({ eaters: [anna, beat, cleo] }), id, version: await versionOf(id) });
  expect(await storedMeal(id)).toMatchObject({ status: "cooked", leftoverShare: 5000 });
  await mark(home, id, "planned");
  await mark(home, rest, "skipped");
  expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 2500, [cleo]: 2500 });
});

describe("two at once", () => {
  const held = async (first: () => Promise<unknown>, second: () => Promise<unknown>) => {
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal where id = ${id} for update`, async (waiting) => {
      results = [outcome(first())];
      await waiting(1);
      results.push(outcome(second()));
      await waiting(2);
    });
    return Promise.all(results);
  };
  const takenNow = async () => {
    const { leftoverShare, leftoverTaken } = await mealOf(kitchen.home, id, TODAY);
    expect(leftoverTaken).toBeLessThanOrEqual(leftoverShare);
    return leftoverTaken;
  };
  const back = (status: "planned" | "cooked" = "planned") => () => mark(kitchen.home, rest, status);
  const planOther = () => saveMeal(kitchen.home, leftover(4000, LATER));

  test.each(["planned", "cooked"] as const)("taking it back as %s before somebody plans the same leaves nothing for them", async (status) => {
    expect(await held(back(status), planOther)).toEqual(["done", expect.any(NotEnoughLeftError)]);
    expect(await takenNow()).toBe(5000);
  });

  test("whoever plans it first keeps it", async () => {
    expect(await held(planOther, back())).toEqual(["done", expect.any(NotEnoughLeftError)]);
    expect(await takenNow()).toBe(4000);
  });

  test("two leftovers that come back share what there is", async () => {
    const other = await saveMeal(kitchen.home, leftover(3000, LATER));
    await mark(kitchen.home, other, "skipped");
    expect(await held(back(), () => mark(kitchen.home, other, "planned"))).toEqual(["done", expect.any(NotEnoughLeftError)]);
    expect(await takenNow()).toBe(5000);
  });

  test("cooking less, then taking it back", async () => {
    // Its share is another one now, so whoever takes it back has to look at it first.
    expect(await held(() => change({ servingsToCook: 3 }), back())).toEqual(["done", expect.any(ConflictError)]);
    await expect(back()()).rejects.toThrow(NotEnoughLeftError);
    expect(await takenNow()).toBe(0);
  });

  test("taking it back, then cooking less", async () => {
    expect(await held(back(), () => change({ servingsToCook: 3 }))).toEqual(["done", expect.any(NotEnoughLeftError)]);
    expect(await takenNow()).toBe(5000);
  });

  test("the dish is deleted, then it comes back", async () => {
    const version = await versionOf(id);
    expect(await held(() => deleteMeal(kitchen.home, id, { version, withLeftovers: true }), back())).toEqual(["done", expect.any(NotFoundError)]);
    expect(await db.select().from(plannedMeal)).toEqual([]);
  });

  test("it comes back, and then goes with the dish", async () => {
    const version = await versionOf(id);
    expect(await held(back(), () => deleteMeal(kitchen.home, id, { version, withLeftovers: true }))).toEqual(["done", "done"]);
    expect(await db.select().from(plannedMeal)).toEqual([]);
  });

  test("two phones that take it back do it once", async () => {
    expect(await held(back(), back())).toEqual(["done", "done"]);
    expect(await takenNow()).toBe(5000);
  });

  test("one takes it back as it was, and the other corrects it", async () => {
    const version = await versionOf(rest);
    const correct = () => correctMeal(kitchen.home, { ...leftover(1000), id: rest, version });
    expect(await held(back(), correct)).toEqual(["done", expect.any(ConflictError)]);
    expect(await takenNow()).toBe(5000);
  });
});
