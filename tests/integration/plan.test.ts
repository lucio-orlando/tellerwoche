import { eq, sql } from "drizzle-orm";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { addDays, daysOf } from "@/domain/dates";
import { keepLeftovers } from "@/domain/meal";
import { isOver } from "@/domain/planned";
import { suggestShares, validateShares, WHOLE } from "@/domain/portions";
import { correctMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createFood, updateFoodPrefs } from "@/server/foods";
import type { MealInput } from "@/server/meal-input";
import { saveGoals, setGoalVisibility } from "@/server/people";
import type { Goals } from "@/server/person-rows";
import {
  deleteMeal,
  getPlannedLines,
  getWeek,
  HasLeftoversError,
  LeftoverTooEarlyError,
  MealSettledError,
  NoServingsError,
  NotEnoughLeftError,
  RecipeArchivedError,
  saveMeal,
} from "@/server/plan";
import { leaveMeals } from "@/server/meal-shares";
import { archiveRecipe, getRecipe, saveIngredient, saveRecipe } from "@/server/recipes";
import { setTracking } from "@/server/stock";
import { seeded } from "../unit/seeded";
import { startDatabase, whileLocked } from "./auth-helpers";
import { grams, line, mealOf, newDish, newHousehold, newPerson, outcome, plan, settle, sharesOf } from "./plan-helpers";

// A Wednesday. Its week goes on into the next year.
const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW, SUNDAY] = [addDays(TODAY, -1), addDays(TODAY, 1), addDays(TODAY, 4)];
const NO_GOALS: Goals = { kcal: null, protein: null, fat: null, carbs: null };

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let anna: string;
let beat: string;
let rice: string;
let chicken: string;
let dish: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  anna = home.personId;
  beat = await newPerson(home, "Beat");
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
  chicken = await createFood(home, { name: "Poulet", section: "fleisch_fisch", per100g: { kcal: 110, protein: 23, fat: 2, carbs: 0 } });
  // 700 kcal and 14 g protein, 440 kcal and 92 g protein
  dish = await newDish(home, [grams(200, rice), grams(400, chicken)]);
  return () => void vi.useRealTimers();
});

const setGoal = (personId: string, kcal: number | null) =>
  db.update(person).set({ goalKcal: kcal }).where(eq(person.id, personId));
const byHand = (shares: Record<string, number>, leftoverShare = 0, guestShare = 0) => ({ shares, guestShare, leftoverShare });
const leftover = (sourceMealId: string, shares: Record<string, number>, date = TOMORROW): MealInput => ({
  type: "leftover", date, slot: "mittagessen", sourceMealId, shares,
});
const note = (eaters: string[], date = TODAY): MealInput => ({ type: "note", date, slot: "abendessen", text: "Pizzeria", eaters });
const single = (gramsByPerson: Record<string, number>, date = TODAY): MealInput => ({
  type: "food", date, slot: "snack", foodId: rice, gramsByPerson,
});
/** Cooks 4 servings for two, so that half is left over. */
const planWithRest = (date = TODAY) => plan(home, { date, recipeId: dish, eaters: [anna, beat], servingsToCook: 4 });
async function totalsOf(date: string, viewer = home) {
  const day = (await getWeek(viewer, date)).days.find((found) => found.date === date)!;
  return Object.fromEntries(day.totals.map(({ personId, ...rest }) => [personId, rest]));
}
const kcalOf = async (date: string, personId: string) => (await totalsOf(date))[personId]!.total.macros.kcal;
const countMeals = async () => (await db.select().from(plannedMeal)).length;

describe("the week", () => {
  test("has seven days from Monday, also over the turn of the year and for any of its days", async () => {
    const days = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
    for (const day of ["2026-12-28", "2026-12-31", "2027-01-03"]) {
      expect((await getWeek(home, day)).days.map(({ date }) => date)).toEqual(days);
    }
  });

  test.each(["2027-02-29", "2027-1-1", "", "9999-12-31", "0001-01-01"])("%j is no week to look at", async (day) => {
    await expect(getWeek(home, day)).rejects.toThrow(ZodError);
  });

  test("shows a dish with everything the screen needs, and adds up the day", async () => {
    const id = await plan(home, {
      date: TODAY, recipeId: dish, eaters: [beat, anna], servingsToCook: 4, guests: 1,
      manualShares: byHand({ [anna]: 3000, [beat]: 2000 }, 4000, 1000),
    });
    const week = await getWeek(home, TODAY);
    expect(week.people).toMatchObject([
      { id: anna, name: "Anna", isRemoved: false, goalsHidden: false },
      { id: beat, name: "Beat", isRemoved: false },
    ]);
    expect(week.days[2]!.meals).toEqual([
      {
        id, version: 1, date: TODAY, slot: "abendessen", status: "planned", type: "recipe", title: "Reispfanne",
        recipeId: dish, imageId: null, kcalPerServing: 570, recipeServings: 2, servingsToCook: 4, guests: 1, guestShare: 1000,
        leftoverShare: 4000, leftoverTaken: 0, leftovers: [], sharesByHand: true, missing: 0, uncertain: 0, asEaten: null, usedStock: false,
        leftoverServing: { kcalPerServing: 570, missing: 0 },
        eaters: [{ personId: anna, share: 3000, grams: null }, { personId: beat, share: 2000, grams: null }],
      },
    ]);
    // Twice the recipe is 2280 kcal.
    expect(await kcalOf(TODAY, anna)).toBeCloseTo(684);
    expect((await totalsOf(TODAY))[beat]).toMatchObject({ uncounted: 0, total: { missing: 0 } });
    expect(await kcalOf(TODAY, beat)).toBeCloseTo(456);
    expect(await kcalOf(TOMORROW, beat)).toBe(0);
  });

  test("lists the meals of a day from breakfast to dinner", async () => {
    for (const slot of ["abendessen", "snack", "fruehstueck", "mittagessen"] as const) await saveMeal(home, { ...note([anna]), slot });
    expect((await getWeek(home, TODAY)).days[2]!.meals.map(({ slot }) => slot)).toEqual([
      "fruehstueck", "mittagessen", "snack", "abendessen",
    ]);
  });

  test("a single food counts per person", async () => {
    const id = await saveMeal(home, single({ [anna]: 50, [beat]: 100.5 }));
    expect(await mealOf(home, id, TODAY, "food")).toMatchObject({
      type: "food", foodId: rice, title: "Reis",
      eaters: [{ personId: anna, grams: 50, share: null }, { personId: beat, grams: 100.5, share: null }],
    });
    expect(await kcalOf(TODAY, anna)).toBeCloseTo(175);
    expect(await kcalOf(TODAY, beat)).toBeCloseTo(351.75);
  });

  test("a note adds one uncounted meal, for its eaters only", async () => {
    await saveMeal(home, note([beat]));
    await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat] });
    const totals = await totalsOf(TODAY);
    expect([totals[anna]!.uncounted, totals[beat]!.uncounted]).toEqual([0, 1]);
    expect(totals[beat]!.total.macros.kcal).toBeCloseTo(570);
  });

  test("says how many ingredients are missing or not confirmed", async () => {
    const recipeId = await newDish(home, [
      grams(200, rice, { uncertain: true }), line("etwas", { status: "unresolved" }), line("1 Bund Dill", { foodId: chicken }), line("Salz", { status: "to_taste" }),
    ]);
    const id = await plan(home, { date: TODAY, recipeId, eaters: [anna] });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ missing: 2, uncertain: 1 });
    expect((await totalsOf(TODAY))[anna]).toMatchObject({ uncounted: 0, total: { missing: 2 } });
    expect((await totalsOf(TODAY))[beat]).toMatchObject({ uncounted: 0, total: { missing: 0 } });
  });

  test("needs the same few queries for one meal and for a full week", async () => {
    const queries = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
    const countQueries = async (work: () => Promise<unknown>) => {
      queries.mockClear();
      await work();
      return queries.mock.calls.length;
    };
    try {
      await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat] });
      const few = await countQueries(() => getWeek(home, TODAY));
      for (const date of daysOf("2026-12-28", SUNDAY)) {
        const recipeId = await newDish(home, [grams(100, rice), grams(50, chicken)], { title: date });
        const source = await plan(home, { date, recipeId, eaters: [anna, beat], servingsToCook: 4 });
        for (const input of [leftover(source, { [anna]: 100 }, date), single({ [beat]: 10 }, date), note([anna], date)]) await saveMeal(home, input);
      }
      // Days that are over are settled first, but only once.
      await getWeek(home, TODAY);
      expect(await countQueries(() => getWeek(home, TODAY))).toBe(few);
      expect(few).toBeLessThanOrEqual(9);
      expect((await getWeek(home, TODAY)).days.map(({ meals }) => meals.length)).toEqual([4, 4, 5, 4, 4, 4, 4]);
      expect(await countQueries(() => getPlannedLines(home, { from: TODAY, to: SUNDAY }))).toBeLessThanOrEqual(few);
    } finally {
      queries.mockRestore();
    }
  });
});

describe("shares", () => {
  test("follow the goals, and one serving more per head is left over", async () => {
    await setGoal(anna, 2000);
    await setGoal(beat, 3000);
    const id = await planWithRest();
    expect(await sharesOf(id)).toEqual({ [anna]: 2000, [beat]: 3000 });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ leftoverShare: 5000, guestShare: 0, sharesByHand: false });
  });

  test("everything can be left over, when somebody cooks ahead", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [], servingsToCook: 4 });
    await saveMeal(home, leftover(id, { [beat]: 5000 }));
    expect(await mealOf(home, id, TODAY)).toMatchObject({ eaters: [], leftoverShare: 10_000, leftoverTaken: 5000 });
    expect(await kcalOf(TOMORROW, beat)).toBeCloseTo(1140);
  });

  const saveAnna = (shares: ReturnType<typeof byHand>, more = {}) =>
    plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat], manualShares: shares, ...more });

  test("set by hand have to make 10,000, for exactly the people who eat", async () => {
    const wrong = [
      byHand({ [anna]: 5000, [beat]: 4999 }),
      byHand({ [anna]: 5000, [beat]: 5001 }),
      byHand({ [anna]: 11_000, [beat]: -1000 }),
      byHand({ [anna]: 4999.5, [beat]: 5000.5 }),
      byHand({ [anna]: 10_000 }),
      byHand({ [anna]: 5000, [home.householdId]: 5000 }),
      byHand({ [anna]: 5000, [beat]: 4000 }, 0, 1000),
    ];
    for (const shares of wrong) await expect(saveAnna(shares), JSON.stringify(shares)).rejects.toThrow(ZodError);
    expect(await countMeals()).toBe(0);
    await saveAnna(byHand({ [anna]: 5000, [beat]: 4000 }, 0, 1000), { guests: 1 });
  });

  test("set by hand survive new goals, automatic ones from today on follow them", async () => {
    const at = (date: string, manualShares?: ReturnType<typeof byHand>) =>
      plan(home, { date, recipeId: dish, eaters: [anna, beat], manualShares });
    const [past, today, later, own] = [await at(YESTERDAY), await at(TODAY), await at(SUNDAY), await at(TODAY, byHand({ [anna]: 5000, [beat]: 5000 }))];
    await setGoal(beat, 3000);
    await saveAsAnna(1000);
    const equal = { [anna]: 5000, [beat]: 5000 };
    const byGoals = { [anna]: 2500, [beat]: 7500 };
    expect(await Promise.all([past, today, later, own].map(sharesOf))).toEqual([equal, byGoals, byGoals, equal]);
    // Whoever has the meal open can still save it.
    expect(await mealOf(home, today, TODAY)).toMatchObject({ version: 1 });
  });

  test("are automatic again when somebody saves the meal without any", async () => {
    const id = await saveAnna(byHand({ [anna]: 9000, [beat]: 1000 }));
    await saveAnna(undefined as never, { id, version: 1 });
    expect(await sharesOf(id)).toEqual({ [anna]: 5000, [beat]: 5000 });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ sharesByHand: false, version: 2 });
  });

  test("new goals never take away a leftover that is planned, not even by a rounded point", async () => {
    const cleo = await newPerson(home, "Cleo", 1000);
    await setGoal(beat, 1000);
    await setGoal(anna, 1000);
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat, cleo], servingsToCook: 3.5 });
    const { leftoverShare } = await mealOf(home, id, TODAY);
    await saveMeal(home, leftover(id, { [anna]: leftoverShare }));
    for (let kcal = 1000; kcal < 1100; kcal += 7) {
      await saveAsAnna(kcal);
      const meal = await mealOf(home, id, TODAY);
      expect(meal.leftoverShare).toBeGreaterThanOrEqual(meal.leftoverTaken);
      expect(meal.eaters.reduce((sum, { share }) => sum + share!, meal.leftoverShare)).toBe(10_000);
    }
  });
});

/** Goals are changed by the person themselves, who needs a login for that. */
async function saveAsAnna(kcal: number) {
  const [login] = await db.execute<{ id: string }>(sql`
    insert into "user" (email, password_hash) values ('anna@example.ch', 'none')
    on conflict (email) do update set password_hash = 'none' returning id`);
  await db.update(person).set({ userId: login!.id }).where(eq(person.id, anna));
  await saveGoals({ ...home, userId: login!.id }, anna, { ...NO_GOALS, kcal });
}
const asAdmin = () => ({ ...home, role: "admin" as const });

test("a dish that is already settled today keeps its shares when a goal changes", async () => {
  await setGoal(beat, 3000);
  const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat] });
  await settle(id, {});
  const before = await sharesOf(id);
  await saveAsAnna(1000);
  expect(await sharesOf(id)).toEqual(before);
});

describe("a dish of today that is over", () => {
  /** Breakfast is, and dinner is not. */
  const eatenDish = () => plan(home, { date: TODAY, slot: "fruehstueck", recipeId: dish, eaters: [anna, beat], servingsToCook: 4 });
  const equal = () => ({ [anna]: 2500, [beat]: 2500 });

  test("keeps its shares when a goal changes, unlike what is still to come", async () => {
    await setGoal(beat, 3000);
    await setGoal(anna, 3000);
    const [eaten, coming] = [await eatenDish(), await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat] })];
    await saveAsAnna(1000);
    expect([await sharesOf(eaten), await sharesOf(coming)]).toEqual([equal(), { [anna]: 2500, [beat]: 7500 }]);
    // Neither what is planned of it changes that, nor another part of the day.
    const rest = await saveMeal(home, leftover(eaten, { [anna]: 5000 }));
    expect(await sharesOf(eaten)).toEqual(equal());
    await deleteMeal(home, rest, { version: 1, withLeftovers: false });
    await plan(home, { id: eaten, version: 1, date: TODAY, slot: "fruehstueck", recipeId: dish, eaters: [anna, beat], servingsToCook: 4 });
    expect(await sharesOf(eaten)).toEqual(equal());
    // Whoever changes the table wants it divided anew.
    await plan(home, { id: eaten, version: 2, date: TODAY, slot: "fruehstueck", recipeId: dish, eaters: [anna, beat], servingsToCook: 2 });
    expect(await sharesOf(eaten)).toEqual({ [anna]: 2500, [beat]: 7500 });
  });

  test("moved to the evening, it is still to come", async () => {
    await setGoal(beat, 3000);
    await setGoal(anna, 3000);
    const eaten = await eatenDish();
    await saveAsAnna(1000);
    await plan(home, { id: eaten, version: 1, date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 4 });
    expect(await sharesOf(eaten)).toEqual({ [anna]: 1250, [beat]: 3750 });
  });
});

describe("leftovers", () => {
  test("count for whoever eats them, and show where they come from", async () => {
    const source = await planWithRest();
    const id = await saveMeal(home, leftover(source, { [beat]: 3000 }));
    expect(await mealOf(home, id, TOMORROW, "leftover")).toMatchObject({
      type: "leftover", title: "Reispfanne", recipeId: dish, imageId: null,
      source: { mealId: source, date: TODAY, leftoverShare: 5000, leftoverTaken: 3000 },
      eaters: [{ personId: beat, share: 3000, grams: null }],
    });
    expect(await mealOf(home, source, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 3000 });
    expect(await kcalOf(TOMORROW, beat)).toBeCloseTo(684);
  });

  test("of last week are found in this one", async () => {
    const source = await planWithRest("2026-12-27");
    const id = await saveMeal(home, leftover(source, { [anna]: 5000 }, "2026-12-28"));
    expect(await mealOf(home, id, "2026-12-28", "leftover")).toMatchObject({ source: { date: "2026-12-27" }, missing: 0 });
    expect(await kcalOf("2026-12-28", anna)).toBeCloseTo(1140);
  });

  test("cannot be more than what is left, and an own change counts only once", async () => {
    const source = await planWithRest();
    const id = await saveMeal(home, leftover(source, { [anna]: 3000 }));
    await expect(saveMeal(home, leftover(source, { [beat]: 2001 }))).rejects.toMatchObject({ leftoverShare: 5000, taken: 3000 });
    await saveMeal(home, { ...leftover(source, { [anna]: 2000, [beat]: 3000 }), id, version: 1 });
    await expect(saveMeal(home, leftover(source, { [beat]: 1 }))).rejects.toThrow(NotEnoughLeftError);
    expect(await countMeals()).toBe(2);
  });

  test("two people taking the last one at once: one of them gets it", async () => {
    const source = await planWithRest();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal where id = ${source} for update`, async (waiting) => {
      results = [outcome(saveMeal(home, leftover(source, { [anna]: 3000 })))];
      await waiting(1);
      results.push(outcome(saveMeal(home, leftover(source, { [beat]: 3000 }))));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", expect.any(NotEnoughLeftError)]);
    expect(await mealOf(home, source, TODAY)).toMatchObject({ leftoverTaken: 3000 });
  });

  test("cannot be eaten before the day on which the dish is cooked, whichever of the two moves", async () => {
    const source = await planWithRest();
    await expect(saveMeal(home, leftover(source, { [anna]: 100 }, YESTERDAY))).rejects.toThrow(LeftoverTooEarlyError);
    await saveMeal(home, leftover(source, { [anna]: 100 }, TODAY));
    await expect(plan(home, { id: source, version: 1, date: TOMORROW, recipeId: dish, eaters: [anna, beat], servingsToCook: 4 })).rejects.toThrow(LeftoverTooEarlyError);
    await plan(home, { id: source, version: 1, date: YESTERDAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 4 });
  });

  test("less cannot be left over than is planned already, by hand or by cooking less", async () => {
    const source = await planWithRest();
    await saveMeal(home, leftover(source, { [anna]: 4000 }));
    const change = (more: Partial<Extract<MealInput, { type: "recipe" }>>) =>
      plan(home, { id: source, version: 1, date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 4, ...more });
    const refused = { leftoverShare: expect.any(Number), taken: 4000 };
    await expect(change({ manualShares: byHand({ [anna]: 3001, [beat]: 3001 }, 3998) })).rejects.toMatchObject(refused);
    await expect(change({ servingsToCook: 3 })).rejects.toThrow(NotEnoughLeftError);
    await expect(change({ guests: 1 })).rejects.toThrow(NotEnoughLeftError);
    expect(await mealOf(home, source, TODAY)).toMatchObject({ version: 1, leftoverShare: 5000 });
    await change({ manualShares: byHand({ [anna]: 1000, [beat]: 1000 }, 8000) });
    await saveMeal(home, leftover(source, { [anna]: 4000 }));
    await expect(change({ version: 2 })).rejects.toMatchObject({ leftoverShare: 5000, taken: 8000 });
  });

  test("a split that is automatic again may be a rounded point short of what is planned", async () => {
    const cleo = await newPerson(home, "Cleo", 1000);
    await setGoal(anna, 1000);
    const table = { eaters: [anna, beat, cleo], servingsToCook: 3.5 };
    const suggested = (kcalGoal: number) =>
      suggestShares({ eaters: [anna, beat, cleo].map((personId) => ({ personId, kcalGoal: personId === beat ? kcalGoal : 1000 })), guests: 0, servingsToCook: 3.5 });
    const goal = Array.from({ length: 1000 }, (_, i) => 1000 + i).find((kcal) => suggested(kcal).leftoverShare === 1428);
    await setGoal(beat, goal!);
    const meal = { date: TODAY, recipeId: dish, ...table };
    const id = await plan(home, { ...meal, manualShares: byHand({ [anna]: 2857, [beat]: 2857, [cleo]: 2857 }, 1429) });
    await saveMeal(home, leftover(id, { [anna]: 1429 }));
    await plan(home, { ...meal, id, version: 1 });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ sharesByHand: false, leftoverShare: 1429 });
  });

  test("come from a planned recipe, and not from a leftover, a food, a note or a skipped dish", async () => {
    const source = await planWithRest();
    const sources = [await saveMeal(home, leftover(source, { [anna]: 100 })), await saveMeal(home, single({ [anna]: 5 })), await saveMeal(home, note([anna]))];
    for (const id of sources) await expect(saveMeal(home, leftover(id, { [anna]: 1 }))).rejects.toThrow(NotFoundError);
    await settle(source, null, "skipped");
    await expect(saveMeal(home, leftover(source, { [anna]: 1 }))).rejects.toThrow(NotEnoughLeftError);
    await settle(source, {});
    await saveMeal(home, leftover(source, { [anna]: 1 }));
  });

  test("a leftover stays one, and nothing else becomes one", async () => {
    const source = await planWithRest();
    const [rest, pizza] = [await saveMeal(home, leftover(source, { [anna]: 100 })), await saveMeal(home, note([anna]))];
    await expect(saveMeal(home, { ...note([anna]), id: rest, version: 1 })).rejects.toThrow(NotFoundError);
    await expect(saveMeal(home, { ...leftover(source, { [anna]: 100 }), id: pizza, version: 1 })).rejects.toThrow(NotFoundError);
  });
});

describe("a planned leftover when another amount is cooked", () => {
  const cookFor = (id: string, version: number, servingsToCook: number, more: { guests?: number; eaters?: string[] } = {}) =>
    plan(home, { id, version, date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook, ...more });

  test("stays as many servings, and its version tells whoever has it open", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 5 });
    const rest = await saveMeal(home, leftover(id, { [anna]: 2000 }));
    const before = await kcalOf(TOMORROW, anna);
    for (const [i, [servings, share]] of ([[10, 1000], [7, 1429], [5, 2000]] as const).entries()) {
      await cookFor(id, i + 1, servings);
      expect(await sharesOf(rest)).toEqual({ [anna]: share });
      expect(await mealOf(home, rest, TOMORROW, "leftover")).toMatchObject({ version: i + 2 });
      expect(Math.abs((await kcalOf(TOMORROW, anna)) - before)).toBeLessThan(1);
    }
    expect(await kcalOf(TOMORROW, anna)).toBe(before);
  });

  test("still fits when guests come and more is cooked for them", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 4 });
    const rests = [await saveMeal(home, leftover(id, { [anna]: 1667, [beat]: 1666 })), await saveMeal(home, leftover(id, { [beat]: 1667 }))];
    await cookFor(id, 1, 6, { guests: 2 });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ leftoverShare: 3333, leftoverTaken: 3333, guests: 2 });
    for (const rest of rests) for (const share of Object.values(await sharesOf(rest))) expect(share).toBeCloseTo(1111, -1);
  });

  test("is refused if it does not fit any more, and nothing changes", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 5 });
    const rest = await saveMeal(home, leftover(id, { [anna]: 4000 }));
    await expect(cookFor(id, 1, 3)).rejects.toMatchObject({ leftoverShare: 3333, taken: 6667 });
    await expect(cookFor(id, 1, 1)).rejects.toThrow(NotEnoughLeftError);
    expect(await sharesOf(rest)).toEqual({ [anna]: 4000 });
    expect(await mealOf(home, rest, TOMORROW, "leftover")).toMatchObject({ version: 1 });
    await cookFor(id, 1, 4);
    expect(await sharesOf(rest)).toEqual({ [anna]: 5000 });
  });

  describe("and the dish is split by hand", () => {
    const cookByHand = (id: string | undefined, servingsToCook: number, shares: number[], leftoverShare: number) => {
      const manualShares = byHand(Object.fromEntries(shares.map((share, i) => [[anna, beat][i]!, share])), leftoverShare);
      return plan(home, { id, version: id === undefined ? undefined : 1, date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook, manualShares });
    };

    test.each([
      ["less", 4, [2500, 2500], 3, [1667, 1667], 6667],
      ["more", 3, [1667, 1667], 4, [2501, 2500], 5000],
      ["far more", 1, [1993, 1993], 10, [4700, 4700], 601],
      ["as much", 3, [1666, 1667], 3, [1667, 1667], 6667],
    ] as const)("fits when %s is cooked, although a rounded point is lacking", async (_what, from, before, to, now, taken) => {
      const left = (shares: readonly number[]) => WHOLE - shares[0]! - shares[1]!;
      const id = await cookByHand(undefined, from, [...before], left(before));
      const rest = await saveMeal(home, leftover(id, { [anna]: left(before) }));
      expect(left(now)).toBe(taken - 1);
      await cookByHand(id, to, [...now], left(now));
      expect(await sharesOf(rest)).toEqual({ [anna]: taken });
      expect(await mealOf(home, id, TODAY)).toMatchObject({ sharesByHand: true, leftoverShare: taken, leftoverTaken: taken });
      const eaten = await sharesOf(id);
      expect(eaten[anna]! + eaten[beat]!).toBe(WHOLE - taken);
    });

    test("fits with several leftovers, each of them rounded", async () => {
      // A quarter of a serving each, which is 208.33 points of 12 servings, and somebody has 209 instead.
      const id = await cookByHand(undefined, 12, [2000, 2000], 6000);
      for (const day of [TODAY, TOMORROW]) await saveMeal(home, leftover(id, { [anna]: 209, [beat]: 209 }, day));
      await cookByHand(id, 2, [2500, 2500], 5000);
      expect(await mealOf(home, id, TODAY)).toMatchObject({ leftoverShare: 5016, leftoverTaken: 5016 });
    });

    test("is refused if more is lacking than rounding explains", async () => {
      const id = await cookByHand(undefined, 4, [2500, 2500], 5000);
      const rest = await saveMeal(home, leftover(id, { [anna]: 5000 }));
      await expect(cookByHand(id, 3, [1668, 1668], 6664)).rejects.toMatchObject({ leftoverShare: 6664, taken: 6667 });
      expect(await sharesOf(rest)).toEqual({ [anna]: 5000 });
    });

    test("is refused if the leftovers would be more than the whole dish", async () => {
      // Half a serving each, which is 416.67 points of 12 servings.
      const id = await cookByHand(undefined, 12, [2000, 2000], 6000);
      for (const day of [TODAY, TOMORROW]) await saveMeal(home, leftover(id, { [anna]: 417, [beat]: 417 }, day));
      await expect(cookByHand(id, 2, [1, 1], 9998)).rejects.toMatchObject({ leftoverShare: 9998, taken: 10_008 });
    });
  });

  test("is left alone when other people eat of the same amount", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 5 });
    const rest = await saveMeal(home, leftover(id, { [anna]: 2000 }));
    await cookFor(id, 1, 5, { eaters: [anna] });
    expect(await sharesOf(rest)).toEqual({ [anna]: 2000 });
    expect(await mealOf(home, rest, TOMORROW, "leftover")).toMatchObject({ version: 1 });
  });
});

describe("a dish that gives way to a planned leftover", () => {
  let source: string;
  let rest: string;
  const shares = () => sharesOf(source);

  // Everybody has less than the app would suggest, as after the removal of a person.
  beforeEach(async () => {
    source = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 4, manualShares: byHand({ [anna]: 1000, [beat]: 1000 }, 8000) });
    rest = await saveMeal(home, leftover(source, { [anna]: 8000 }));
    await db.update(plannedMeal).set({ sharesByHand: false }).where(eq(plannedMeal.id, source));
  });

  test("is split again when the leftover is deleted, becomes smaller or comes from another dish", async () => {
    await saveMeal(home, { ...leftover(source, { [anna]: 6000 }), id: rest, version: 1 });
    expect(await shares()).toEqual({ [anna]: 2000, [beat]: 2000 });
    const other = await planWithRest();
    await saveMeal(home, { ...leftover(other, { [anna]: 5000 }), id: rest, version: 2 });
    expect(await shares()).toEqual({ [anna]: 2500, [beat]: 2500 });
    expect(await mealOf(home, source, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 0, version: 1 });
  });

  test("is split again when the leftover is deleted", async () => {
    await deleteMeal(home, rest, { version: 1, withLeftovers: false });
    expect(await shares()).toEqual({ [anna]: 2500, [beat]: 2500 });
  });

  test.each<[string, () => Promise<unknown>]>([
    ["split by hand", () => db.update(plannedMeal).set({ sharesByHand: true }).where(eq(plannedMeal.id, source))],
    ["settled", () => settle(source, {})],
    ["in the past", () => db.update(plannedMeal).set({ date: YESTERDAY }).where(eq(plannedMeal.id, source))],
  ])("stays as it is when it is %s", async (_name, prepare) => {
    await prepare();
    await deleteMeal(home, rest, { version: 1, withLeftovers: false });
    expect(await shares()).toEqual({ [anna]: 1000, [beat]: 1000 });
  });

  test("two leftovers that change places do not block each other", async () => {
    const other = await planWithRest();
    const second = await saveMeal(home, leftover(other, { [beat]: 1000 }));
    const [first] = [source, other].sort();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal where id = ${first!} for update`, async (waiting) => {
      results = [outcome(saveMeal(home, { ...leftover(other, { [anna]: 1000 }), id: rest, version: 1 }))];
      await waiting(1);
      results.push(outcome(saveMeal(home, { ...leftover(source, { [beat]: 1000 }), id: second, version: 1 })));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await shares()).toEqual({ [anna]: 2500, [beat]: 2500 });
  });

  test("a leftover that moves to another dish while somebody deletes it stays", async () => {
    const other = await planWithRest();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal where id = ${rest} for update`, async (waiting) => {
      results = [outcome(saveMeal(home, { ...leftover(other, { [anna]: 1000 }), id: rest, version: 1 }))];
      await waiting(1);
      results.push(outcome(deleteMeal(home, rest, { version: 1, withLeftovers: false })));
      await waiting(2);
    });
    // Whoever deletes waits for the move, so it finds a meal that nobody has asked to delete.
    expect(await Promise.all(results)).toEqual(["done", expect.any(ConflictError)]);
  });
});

describe("deleting", () => {
  test("is refused if somebody has changed the meal since", async () => {
    const id = await planWithRest();
    await saveMeal(home, { ...note([anna], TOMORROW), id, version: 1 });
    for (const version of [1, 3]) await expect(deleteMeal(home, id, { version, withLeftovers: false })).rejects.toThrow(ConflictError);
    for (const version of [undefined, "2", 0]) {
      await expect(deleteMeal(home, id, { version: version as number, withLeftovers: false })).rejects.toThrow(ZodError);
    }
    expect(await countMeals()).toBe(1);
    await deleteMeal(home, id, { version: 2, withLeftovers: false });
    expect(await countMeals()).toBe(0);
  });

  test("while somebody changes the meal is refused, too", async () => {
    const id = await planWithRest();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(saveMeal(home, { ...note([anna]), id, version: 1 }))];
      await waiting(1);
      results.push(outcome(deleteMeal(home, id, { version: 1, withLeftovers: false })));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", expect.any(ConflictError)]);
    expect(await countMeals()).toBe(1);
  });

  test("a dish with leftovers asks first, and then takes them along", async () => {
    const source = await planWithRest();
    for (const who of [anna, beat]) await saveMeal(home, leftover(source, { [who]: 1000 }));
    await expect(deleteMeal(home, source, { version: 1, withLeftovers: false })).rejects.toMatchObject({ count: 2 });
    expect(await countMeals()).toBe(3);
    await deleteMeal(home, source, { version: 1, withLeftovers: true });
    expect([await countMeals(), (await db.select().from(mealShare)).length]).toEqual([0, 0]);
    await expect(deleteMeal(home, source, { version: 1, withLeftovers: true })).rejects.toThrow(NotFoundError);
  });

  test("a leftover makes room for another", async () => {
    const source = await planWithRest();
    const id = await saveMeal(home, leftover(source, { [anna]: 5000 }));
    await deleteMeal(home, id, { version: 1, withLeftovers: false });
    await saveMeal(home, leftover(source, { [beat]: 5000 }));
  });

  test("a dish with leftovers cannot turn into something else", async () => {
    const source = await planWithRest();
    await saveMeal(home, leftover(source, { [anna]: 1000 }));
    await expect(saveMeal(home, { ...note([anna]), id: source, version: 1 })).rejects.toThrow(HasLeftoversError);
    await expect(saveMeal(home, { ...single({ [anna]: 5 }), id: source, version: 1 })).rejects.toThrow(HasLeftoversError);
  });

  test.each([
    ["the leftover", ["done", expect.any(HasLeftoversError)], 2],
    ["the deletion", [expect.any(NotFoundError), "done"], 0],
  ])("a dish while somebody plans its leftover, %s first", async (first, expected, left) => {
    const source = await planWithRest();
    const work = [() => saveMeal(home, leftover(source, { [anna]: 1000 })), () => deleteMeal(home, source, { version: 1, withLeftovers: false })];
    const order = first === "the leftover" ? [0, 1] : [1, 0];
    const results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal where id = ${source} for update`, async (waiting) => {
      for (const [i, index] of order.entries()) {
        results[index] = outcome(work[index]!());
        await waiting(i + 1);
      }
    });
    expect(await Promise.all(results)).toEqual(expected);
    expect(await countMeals()).toBe(left);
  });

  test("a dish and a change of its leftover do not block each other", async () => {
    const source = await planWithRest();
    const id = await saveMeal(home, leftover(source, { [anna]: 1000 }));
    let results: Promise<unknown>[] = [];
    // The change stops between the two meals that both need.
    await whileLocked(sql`select 1 from planned_meal where id = ${id} for update`, async (waiting) => {
      results = [outcome(saveMeal(home, { ...leftover(source, { [anna]: 2000 }), id, version: 1 }))];
      await waiting(1);
      results.push(outcome(deleteMeal(home, source, { version: 1, withLeftovers: true })));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await countMeals()).toBe(0);
  });
});

describe("two people at once", () => {
  test("a change based on an old version is refused and changes nothing", async () => {
    const id = await planWithRest();
    await saveMeal(home, { ...note([anna]), id, version: 1 });
    const stored = await getWeek(home, TODAY);
    await expect(plan(home, { id, version: 1, date: TOMORROW, recipeId: dish, eaters: [beat] })).rejects.toThrow(ConflictError);
    expect(await getWeek(home, TODAY)).toEqual(stored);
    await expect(saveMeal(home, { ...note([anna]), id })).rejects.toThrow(ZodError);
  });

  test("two changes of the same meal: the second is refused", async () => {
    const id = await planWithRest();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(saveMeal(home, { ...note([anna]), id, version: 1 }))];
      await waiting(1);
      results.push(outcome(saveMeal(home, { ...single({ [beat]: 5 }), id, version: 1 })));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", expect.any(ConflictError)]);
    expect(await mealOf(home, id, TODAY, "note")).toMatchObject({ type: "note", version: 2, eaters: [{ personId: anna }] });
  });

  test.each(["the meal", "the goal"])("a goal that changes while a meal is saved counts, %s first", async (first) => {
    await setGoal(beat, 3000);
    const id = await planWithRest();
    await db.update(person).set({ userId: null });
    const goal = () => saveGoals(asAdmin(), anna, { ...NO_GOALS, kcal: 1000 });
    const save = () => plan(home, { id, version: 1, date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 2 });
    let results: Promise<unknown>[] = [];
    // Both need the meal, but whoever comes first has the person already.
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(first === "the meal" ? save() : goal())];
      await waiting(1);
      results.push(outcome(first === "the meal" ? goal() : save()));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 7500 });
  });

  test("a new goal costs the same few queries for one dish and for many", async () => {
    const queries = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
    const cost = async (kcal: number) => {
      queries.mockClear();
      await saveGoals(asAdmin(), anna, { ...NO_GOALS, kcal });
      return queries.mock.calls.length;
    };
    try {
      await setGoal(beat, 3000);
      const ids = [await planWithRest()];
      const few = await cost(2000);
      for (let i = 1; i < 12; i++) ids.push(await planWithRest(addDays(TODAY, i)));
      expect(await cost(1000)).toBe(few);
      for (const id of ids) expect(await sharesOf(id)).toEqual({ [anna]: 1250, [beat]: 3750 });
    } finally {
      queries.mockRestore();
    }
  });

  test("a past dish keeps its shares when it moves, until it is planned for today again", async () => {
    const meal = { recipeId: dish, eaters: [anna, beat] };
    const id = await plan(home, { ...meal, date: YESTERDAY });
    await setGoal(anna, 1000);
    await setGoal(beat, 3000);
    await plan(home, { ...meal, id, version: 1, date: addDays(YESTERDAY, -1) });
    expect(await sharesOf(id)).toEqual({ [anna]: 5000, [beat]: 5000 });
    await plan(home, { ...meal, id, version: 2, date: TODAY });
    expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 7500 });
  });

  test("two goals that change at once both count", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna, beat] });
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [[anna, 1000], [beat, 4000]].map(([who, kcal]) =>
        outcome(saveGoals(asAdmin(), who as string, { ...NO_GOALS, kcal: kcal as number })));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await sharesOf(id)).toEqual({ [anna]: 2000, [beat]: 8000 });
  });
});

describe("recipes", () => {
  test("a change reaches meals to come, but not one that is settled", async () => {
    const ids = [await plan(home, { date: YESTERDAY, recipeId: dish, eaters: [anna] }), await plan(home, { date: TODAY, recipeId: dish, eaters: [anna] })];
    const figures = { [anna]: { macros: { kcal: 570, protein: 53, fat: 5, carbs: 78 }, missing: 1 } };
    await settle(ids[0]!, figures);
    const [first] = (await getRecipe(home, dish)).ingredients;
    await saveIngredient(home, dish, { ...first!, quantity: { min: 400, max: 400 } });
    expect((await totalsOf(YESTERDAY))[anna]).toEqual({ total: figures[anna], uncounted: 0 });
    expect(await mealOf(home, ids[0]!, YESTERDAY)).toMatchObject({ status: "cooked", asEaten: { kcal: 570, missing: 1 }, missing: 0 });
    expect(await kcalOf(TODAY, anna)).toBeCloseTo((1400 + 440) / 2);
  });

  test("what was not known when a meal was settled stays unknown", async () => {
    const id = await saveMeal(home, note([anna], YESTERDAY));
    await settle(id, {});
    expect((await totalsOf(YESTERDAY))[anna]).toMatchObject({ uncounted: 1 });
  });

  test("a skipped meal counts for nobody", async () => {
    const id = await plan(home, { date: YESTERDAY, recipeId: dish, eaters: [anna] });
    await settle(id, null, "skipped");
    expect((await totalsOf(YESTERDAY))[anna]).toMatchObject({ uncounted: 0, total: { macros: { kcal: 0 } } });
  });

  test("a settled meal cannot be changed", async () => {
    const id = await plan(home, { date: TODAY, recipeId: dish, eaters: [anna] });
    await settle(id, {});
    await expect(plan(home, { id, version: 1, date: TODAY, recipeId: dish, eaters: [beat] })).rejects.toThrow(MealSettledError);
  });

  test("one without servings cannot be planned", async () => {
    const recipeId = await newDish(home, [grams(100, rice)], { servings: null });
    await expect(plan(home, { date: TODAY, recipeId, eaters: [anna] })).rejects.toThrow(NoServingsError);
    expect(await countMeals()).toBe(0);
  });

  test.each([
    ["automatically", undefined],
    ["by hand", 6000],
  ])("one without servings any more, split %s: the meal can be moved and deleted, but not cooked differently", async (_name, annas) => {
    const manualShares = annas ? byHand({ [anna]: annas, [beat]: 1000 }, 2000, 1000) : undefined;
    const cleo = await newPerson(home, "Cleo");
    const meal = { recipeId: dish, eaters: [anna, beat], servingsToCook: 4, guests: 1, manualShares };
    const id = await plan(home, { ...meal, date: TODAY });
    await saveRecipe(home, { ...(await getRecipe(home, dish)), servings: null });
    const another = await newDish(home, [grams(100, rice)], { title: "Milchreis" });
    await saveRecipe(home, { ...(await getRecipe(home, another)), servings: null });
    const shares = await sharesOf(id);
    await plan(home, { ...meal, id, version: 1, date: TOMORROW });
    await plan(home, { ...meal, id, version: 2, date: TOMORROW, slot: "mittagessen", eaters: [beat, anna] });
    expect(await sharesOf(id)).toEqual(shares);
    const { guestShare, leftoverShare } = await mealOf(home, id, TOMORROW);
    const parts = { [anna]: shares[anna]!, [beat]: shares[beat]! };
    const changes = [
      { recipeId: another },
      { servingsToCook: 3 },
      { guests: 2 },
      { eaters: [anna], manualShares: undefined },
      { eaters: [anna, cleo], manualShares: undefined },
      { eaters: [anna, beat, cleo], manualShares: undefined },
      // The other way of splitting, and other parts for somebody or for the guest.
      { manualShares: annas ? undefined : byHand(parts, leftoverShare, guestShare) },
      { manualShares: byHand({ [anna]: parts[anna]! - 1, [beat]: parts[beat]! + 1 }, leftoverShare, guestShare) },
      { manualShares: byHand(parts, leftoverShare - 1, guestShare + 1) },
    ];
    for (const change of changes) {
      await expect(plan(home, { ...meal, id, version: 3, date: TOMORROW, ...change }), JSON.stringify(change)).rejects.toThrow(NoServingsError);
    }
    await deleteMeal(home, id, { version: 3, withLeftovers: false });
  });

  test("another one for a dish also changes its leftovers, and whoever has one open is told", async () => {
    const id = await planWithRest();
    const rests = [await saveMeal(home, leftover(id, { [anna]: 1000 })), await saveMeal(home, leftover(id, { [beat]: 1000 }, SUNDAY))];
    expect(await mealOf(home, id, TODAY)).toMatchObject({
      leftovers: [{ mealId: rests[0], date: TOMORROW, slot: "mittagessen" }, { mealId: rests[1], date: SUNDAY, slot: "mittagessen" }],
    });
    const meal = { id, date: TODAY, eaters: [anna, beat], servingsToCook: 4 };
    await plan(home, { ...meal, version: 1, slot: "snack", recipeId: dish });
    expect(await mealOf(home, rests[0]!, TOMORROW)).toMatchObject({ version: 1 });
    await plan(home, { ...meal, version: 2, recipeId: await newDish(home, [grams(100, rice)], { title: "Milchreis" }) });
    for (const [i, date] of [TOMORROW, SUNDAY].entries()) {
      expect(await mealOf(home, rests[i]!, date)).toMatchObject({ version: 2, title: "Milchreis" });
    }
    await expect(saveMeal(home, { ...leftover(id, { [anna]: 500 }), id: rests[0], version: 1 })).rejects.toThrow(ConflictError);
  });

  test("one that loses its servings later never divides by nothing: the meal is not counted", async () => {
    const id = await planWithRest();
    await saveMeal(home, leftover(id, { [anna]: 100 }));
    await saveRecipe(home, { ...(await getRecipe(home, dish)), servings: null });
    expect(await mealOf(home, id, TODAY)).toMatchObject({ recipeServings: null });
    for (const date of [TODAY, TOMORROW]) {
      expect((await totalsOf(date))[anna]).toMatchObject({ uncounted: 1, total: { macros: { kcal: 0 } } });
    }
    expect((await getPlannedLines(home, { from: TODAY })).map(({ grams: weight }) => weight)).toEqual([null, null]);
  });

  test("an archived one stays in its meals, which can be changed, and cannot be planned anew", async () => {
    const id = await planWithRest();
    const other = await newDish(home, [], { title: "Suppe" });
    await archiveRecipe(home, dish);
    expect(await mealOf(home, id, TODAY)).toMatchObject({ title: "Reispfanne" });
    await plan(home, { id, version: 1, date: TOMORROW, recipeId: dish, eaters: [anna] });
    await expect(plan(home, { date: TODAY, recipeId: dish, eaters: [anna] })).rejects.toThrow(RecipeArchivedError);
    await plan(home, { id, version: 2, date: TOMORROW, recipeId: other, eaters: [anna] });
    await expect(plan(home, { id, version: 3, date: TOMORROW, recipeId: dish, eaters: [anna] })).rejects.toThrow(RecipeArchivedError);
  });
});

describe("hidden goals", () => {
  test("the totals of the person are sent to nobody else, whatever they eat", async () => {
    await db.update(person).set({ goalsVisible: null, goalKcal: 2613 }).where(eq(person.id, beat));
    await planWithRest();
    await saveMeal(home, single({ [beat]: 40 }));
    const seen = await getWeek(home, TODAY);
    expect(seen.days.flatMap(({ totals }) => totals.map(({ personId }) => personId))).toEqual(Array(7).fill(anna));
    expect(seen.people.find(({ id }) => id === beat)).toMatchObject({ goals: null, goalsHidden: true });
    // Anna eats 570 kcal, and Beat 710.
    const energies = [...JSON.stringify(seen).matchAll(/"kcal":([\d.]+)/g)].map(([, kcal]) => Math.round(Number(kcal)));
    expect(new Set(energies)).toEqual(new Set([0, 570]));
    const own = await getWeek({ ...home, personId: beat }, TODAY);
    expect(own.days[2]!.totals.map(({ personId }) => personId)).toEqual([anna, beat]);
  });
});

describe("the lines for the shopping list", () => {
  test("hold the food of planned meals, scaled to what is cooked", async () => {
    const recipeId = await newDish(home, [
      grams(200, rice), line("1 Bund Dill", { foodId: chicken }), grams(5, chicken, { status: "to_taste", originalLine: "Poulet nach Belieben" }),
      line("Backpapier", { status: "ignored" }), line("etwas", { status: "unresolved", foodId: rice, uncertain: true }),
    ]);
    await updateFoodPrefs(home, rice, { displayName: "Basmati", section: "sonstiges" });
    await setTracking(home, rice, "simple");
    const source = await plan(home, { date: TODAY, recipeId, eaters: [anna], servingsToCook: 3 });
    const banana = await saveMeal(home, single({ [anna]: 0.1, [beat]: 0.2 }, TOMORROW));
    await saveMeal(home, leftover(source, { [anna]: 1000 }));
    await saveMeal(home, note([anna]));
    const basmati = { id: rice, name: "Basmati", section: "sonstiges", tracking: "simple" };
    const poulet = { id: chicken, name: "Poulet", section: "fleisch_fisch", tracking: "amount" };
    const tonight = { mealId: source, date: TODAY, slot: "abendessen" };
    expect(await getPlannedLines(home, { from: TODAY, to: TOMORROW })).toEqual([
      { ...tonight, food: basmati, text: "200 g", grams: 300 },
      { ...tonight, food: poulet, text: "1 Bund Dill", grams: null },
      { ...tonight, food: poulet, text: "Poulet nach Belieben", grams: null },
      { ...tonight, food: null, text: "etwas", grams: null },
      { mealId: banana, date: TOMORROW, slot: "snack", food: basmati, text: "Basmati", grams: 0.3 },
    ]);
  });

  test("leave out settled meals and days outside the range, whose ends both count", async () => {
    const at = (date: string) => plan(home, { date, recipeId: dish, eaters: [anna] });
    const ids = [await at(YESTERDAY), await at(TODAY), await at(TOMORROW), await at(SUNDAY)];
    const found = async (range: Parameters<typeof getPlannedLines>[1]) =>
      [...new Set((await getPlannedLines(home, range)).map(({ mealId }) => ids.indexOf(mealId)))];
    expect(await found({ from: TODAY, to: TOMORROW })).toEqual([1, 2]);
    expect(await found({ from: TODAY })).toEqual([1, 2, 3]);
    expect(await found({ to: YESTERDAY })).toEqual([0]);
    await settle(ids[1]!, {});
    await settle(ids[2]!, null, "skipped");
    expect(await found({ from: TODAY })).toEqual([3]);
  });

  test("weigh as much as the week says is eaten and left over, for random plans", async () => {
    const random = seeded(7);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    const people = [anna, beat, await newPerson(home, "Cleo", 2100)];
    for (let i = 0; i < 25; i++) {
      const recipeId = await newDish(home, [grams(1 + upTo(900), rice), grams(1 + upTo(900), chicken)], { servings: 1 + upTo(7) });
      await db.delete(plannedMeal);
      const eaters = people.slice(0, 1 + upTo(2));
      const id = await plan(home, { date: TODAY, recipeId, eaters, guests: upTo(2), servingsToCook: (1 + upTo(900)) / 100 });
      const { guestShare, leftoverShare } = await mealOf(home, id, TODAY);
      const eaten = Object.values(await totalsOf(TODAY)).reduce((sum, { total }) => sum + total.macros.kcal, 0);
      const lines = await getPlannedLines(home, { from: TODAY, to: TODAY });
      const bought = lines.reduce((sum, { food, grams: weight }) => sum + (weight! / 100) * (food!.id === rice ? 350 : 110), 0);
      expect(eaten).toBeCloseTo((bought * (10_000 - guestShare - leftoverShare)) / 10_000, 6);
    }
  });
});

describe("random changes", () => {
  const STEPS = 100;

  test("never lose a point of a dish, and always leave the split that the goals suggest", { timeout: 20_000 }, async () => {
    const random = seeded(31);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    const pick = <T>(items: T[]): T => items[upTo(items.length - 1)]!;
    const people = [anna, beat, await newPerson(home, "Cleo"), await newPerson(home, "Dani")];
    const some = () => people.filter(() => upTo(2) > 0);
    const replace = async (i: number) => {
      const id = people[i]!;
      await db.transaction(async (tx) => {
        await tx.update(person).set({ removedAt: new Date() }).where(eq(person.id, id));
        await leaveMeals(tx, home.householdId, id);
      });
      people[i] = await newPerson(home, "Neu", 1000 + upTo(2000));
    };
    const days = daysOf(addDays(TODAY, -2), addDays(TODAY, 4));
    const refusals = [NotEnoughLeftError, LeftoverTooEarlyError, HasLeftoversError];
    let done = 0;
    for (let step = 0; step < STEPS; step++) {
      const rows = await db.select().from(plannedMeal);
      const [dishes, rests] = [rows.filter(({ type }) => type === "recipe"), rows.filter(({ type }) => type === "leftover")];
      type Row = (typeof rows)[number];
      const planDish = (stored?: Row) => {
        const eaters = some();
        const parts = eaters.map(() => upTo(Math.floor(10_000 / (eaters.length + 1))));
        const left = 10_000 - parts.reduce((sum, part) => sum + part, 0);
        const manualShares = upTo(2) ? undefined : byHand(Object.fromEntries(eaters.map((id, i) => [id, parts[i]!])), left);
        const guests = manualShares ? 0 : upTo(2);
        return save({ type: "recipe", slot: "abendessen", date: pick(days), recipeId: dish, eaters, guests, servingsToCook: (1 + upTo(800)) / 100, manualShares }, stored);
      };
      const planRest = (stored?: Row) => save(leftover(pick(dishes).id, { [pick(people)]: 1 + upTo(5000) }, pick(days)), stored);
      // Deleting settles past meals.
      const save = (input: MealInput, stored?: Row) =>
        stored?.status === "cooked"
          ? correctMeal(home, { ...input, id: stored.id, version: stored.version })
          : saveMeal(home, { ...input, ...(stored && { id: stored.id, version: stored.version }) });
      const remove = ({ id, version }: Row) => deleteMeal(home, id, { version, withLeftovers: upTo(1) === 1 });
      const moves = [
        () => planDish(),
        () => saveGoals(asAdmin(), pick(people), { ...NO_GOALS, kcal: upTo(3) ? 1200 + upTo(2000) : null }),
        () => replace(upTo(people.length - 1)),
        ...(dishes.length ? [() => planDish(pick(dishes)), () => planRest(), () => planRest()] : []),
        ...(rests.length ? [() => planRest(pick(rests))] : []),
        ...(rows.length ? [() => remove(pick(rows))] : []),
      ];
      const result = await outcome(pick(moves)());
      if (result === "done") done++;
      else expect(refusals.some((refusal) => result instanceof refusal), String(result)).toBe(true);
      await checkDishes();
    }
    expect(done).toBeGreaterThan(STEPS / 2);
  });

  async function checkDishes() {
    const goals = new Map((await db.select().from(person)).map(({ id, goalKcal }) => [id, goalKcal]));
    const [rows, all] = [await db.select().from(plannedMeal), await db.select().from(mealShare)];
    const of = (mealId: string) => all.filter((row) => row.mealId === mealId);
    for (const { id, type, date, sharesByHand, guests, servingsToCook, guestShare, leftoverShare } of rows) {
      if (type !== "recipe") continue;
      const shares = Object.fromEntries(of(id).map(({ personId, share }) => [personId, share!]));
      const taken = rows.filter(({ sourceMealId }) => sourceMealId === id).flatMap((rest) => of(rest.id)).reduce((sum, { share }) => sum + share!, 0);
      const stored = { shares, guestShare: guestShare!, leftoverShare: leftoverShare! };
      expect(validateShares({ ...stored, shares: Object.values(shares) })).toBe(true);
      expect(taken).toBeLessThanOrEqual(stored.leftoverShare);
      if (sharesByHand || date < TODAY) continue;
      const eaters = Object.keys(shares).map((personId) => ({ personId, kcalGoal: goals.get(personId)! }));
      expect(stored).toEqual(keepLeftovers(suggestShares({ eaters, guests: guests!, servingsToCook: servingsToCook! }), taken));
    }
  }
});

describe("the day", () => {
  test("can be a year away, but no more", async () => {
    for (const days of [-366, 366]) await saveMeal(home, note([anna], addDays(TODAY, days)));
    for (const days of [-367, 367]) await expect(saveMeal(home, note([anna], addDays(TODAY, days)))).rejects.toThrow(ZodError);
    for (const date of ["2027-02-29", "2027-02-30", "0207-01-01", "1.1.2027"]) {
      await expect(saveMeal(home, note([anna], date))).rejects.toMatchObject({ issues: [expect.objectContaining({ path: ["date"] })] });
    }
  });

  // Zurich is ahead of the server, which runs on UTC.
  test.each([
    ["the evening before the clocks go forward", "2027-03-27T22:59:00Z", "2027-03-27"],
    ["midnight before the clocks go forward", "2027-03-27T23:00:00Z", "2027-03-28"],
    ["the evening after it", "2027-03-28T21:59:00Z", "2027-03-28"],
    ["midnight before the clocks go back", "2027-10-30T22:00:00Z", "2027-10-31"],
    ["the last hour of that longer day", "2027-10-31T22:59:00Z", "2027-10-31"],
    ["midnight after it", "2027-10-31T23:00:00Z", "2027-11-01"],
    ["the last hour of the year", "2026-12-31T22:59:00Z", "2026-12-31"],
    ["the new year", "2026-12-31T23:00:00Z", "2027-01-01"],
  ])("changes at midnight in Zurich: %s", async (_name, now, today) => {
    vi.setSystemTime(new Date(now));
    const days = daysOf(addDays(today, -1), addDays(today, 1));
    const ids: string[] = [];
    for (const date of days) ids.push(await plan(home, { date, recipeId: dish, eaters: [anna, beat] }));
    await setGoal(beat, 3000);
    await saveGoals(asAdmin(), anna, { ...NO_GOALS, kcal: 1000 });
    // In the last hour of a day, its dinner is over.
    const ofToday = isOver({ date: today, slot: "abendessen" }, new Date()) ? 5000 : 2500;
    expect((await Promise.all(ids.map(sharesOf))).map((shares) => shares[anna])).toEqual([5000, ofToday, 2500]);
    expect((await getWeek(home, today)).days).toHaveLength(7);
    expect(await mealOf(home, ids[1]!, today)).toMatchObject({ date: today });
  });
});

describe("what comes in", () => {
  const recipeMeal = () => ({ type: "recipe" as const, date: TODAY, slot: "abendessen" as const, recipeId: dish, servingsToCook: 2, eaters: [anna], guests: 0 });
  test.each<[string, object]>([
    ["servings", { servingsToCook: 0 }],
    ["servings", { servingsToCook: 1.005 }],
    ["servings", { servingsToCook: 1000.01 }],
    ["servings", { servingsToCook: Number.NaN }],
    ["guests", { guests: -1 }],
    ["guests", { guests: 0.5 }],
    ["guests", { guests: 100 }],
    ["slot", { slot: "brunch" }],
    ["type", { type: "drink" }],
    ["recipe", { recipeId: "x" }],
    ["version", { id: "00000000-0000-4000-8000-000000000000" }],
  ])("a wrong %s is refused: %j", async (_name, wrong) => {
    await expect(saveMeal(home, { ...recipeMeal(), ...wrong } as MealInput)).rejects.toThrow(ZodError);
  });

  test("a food or a leftover needs somebody who eats something of it, and a note a text", async () => {
    const source = await planWithRest();
    for (const input of [
      single({}), single({ [anna]: 0 }), single({ [anna]: Infinity }), leftover(source, {}), leftover(source, { [anna]: 0 }), { ...note([anna]), text: " \n" } as MealInput,
    ]) await expect(saveMeal(home, input), JSON.stringify(input)).rejects.toThrow(ZodError);
  });

  test("servings may have two decimals", async () => {
    for (const servingsToCook of [0.01, 0.29, 1.1, 2.55, 3.3, 999.99, 1000]) {
      const id = await saveMeal(home, { ...recipeMeal(), servingsToCook });
      expect(await mealOf(home, id, TODAY)).toMatchObject({ servingsToCook });
    }
  });

  test("ids mean the same in capital letters, and nobody eats twice", async () => {
    const [A, B] = [anna.toUpperCase(), beat.toUpperCase()];
    const id = await plan(home, { date: TODAY, recipeId: dish.toUpperCase(), eaters: [A, anna, B], servingsToCook: 4 });
    expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 2500 });
    await plan(home, {
      id: id.toUpperCase(), version: 1, date: TODAY, recipeId: dish, eaters: [anna, beat], servingsToCook: 4, manualShares: byHand({ [A]: 3000, [B]: 2000 }, 5000),
    });
    await saveMeal(home, leftover(id.toUpperCase(), { [A]: 100 }));
    await saveMeal(home, single({ [B]: 100 }));
    await deleteMeal(home, id.toUpperCase(), { version: 2, withLeftovers: true });
    expect(await countMeals()).toBe(1);
  });

  test("the text of a note is one line of plain text", async () => {
    const id = await saveMeal(home, { ...note([]), text: " Bei\n<b>Oma</b>\0 " } as MealInput);
    expect(await mealOf(home, id, TODAY, "note")).toMatchObject({ title: "Bei <b>Oma</b>", eaters: [] });
  });

  test("if the shares cannot be saved, neither is the meal", async () => {
    const id = await planWithRest();
    await db.execute(sql`alter table meal_share add constraint broken check (false) not valid`);
    try {
      await expect(planWithRest()).rejects.toThrow();
      await expect(saveMeal(home, { ...note([anna]), id, version: 1 })).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table meal_share drop constraint broken`);
    }
    expect(await countMeals()).toBe(1);
    expect(await mealOf(home, id, TODAY)).toMatchObject({ type: "recipe", version: 1 });
  });
});

describe("the database itself refuses", () => {
  test.each([
    ["planned_meal_type_fields", sql`update planned_meal set food_id = (select id from food limit 1)`],
    ["planned_meal_type_fields", sql`update planned_meal set note = 'Pizzeria'`],
    ["planned_meal_type_fields", sql`update planned_meal set type = 'note'`],
    ["planned_meal_type_fields", sql`update planned_meal set type = 'drink'`],
    ["planned_meal_type_fields", sql`update planned_meal set guest_share = null`],
    ["planned_meal_shares", sql`update planned_meal set leftover_share = 10001`],
    ["planned_meal_shares", sql`update planned_meal set guest_share = -1`],
    ["planned_meal_snapshot", sql`update planned_meal set snapshot = '{}'`],
    ["planned_meal_snapshot", sql`update planned_meal set snapshot = '{}', status = 'skipped'`],
    ["planned_meal_snapshot", sql`update planned_meal set status = 'cooked'`],
    ["planned_meal_snapshot", sql`update planned_meal set status = 'cooked', snapshot = '{}'`],
    ["planned_meal_snapshot", sql`update planned_meal set cooked_at = now()`],
    ["planned_meal_slot", sql`update planned_meal set slot = 'brunch'`],
    ["planned_meal_status", sql`update planned_meal set status = 'eaten'`],
    ["meal_share_range", sql`update meal_share set share = 10001`],
    ["meal_share_range", sql`update meal_share set share = -1`],
    ["meal_share_one_kind", sql`update meal_share set grams = 5`],
    ["meal_share_person_id_person_id_fk", sql`delete from person where name = 'Beat'`],
  ])("%s", async (constraint, change) => {
    await planWithRest();
    await expect(db.execute(change)).rejects.toMatchObject({ constraint });
  });
});

describe("another household", () => {
  test("sees nothing, and reaches nothing", async () => {
    const source = await planWithRest();
    const [nora, before] = [neighbours.personId, await getWeek(home, TODAY)];
    const own = await newDish(neighbours, []);
    const attempts: Record<string, () => Promise<unknown>> = {
      change: () => saveMeal(neighbours, { ...note([nora]), id: source, version: 1 }),
      delete: () => deleteMeal(neighbours, source, { version: 1, withLeftovers: true }),
      leftover: () => saveMeal(neighbours, leftover(source, { [nora]: 100 })),
      recipe: () => plan(neighbours, { date: TODAY, recipeId: dish, eaters: [nora] }),
      food: () => saveMeal(neighbours, single({ [nora]: 100 })),
      eaters: () => plan(neighbours, { date: TODAY, recipeId: own, eaters: [nora, anna] }),
      "eaters by hand": () => plan(neighbours, { date: TODAY, recipeId: own, eaters: [anna], manualShares: byHand({ [anna]: 10_000 }) }),
      "eaters of a food": () => saveMeal(neighbours, { ...note([anna]) }),
    };
    for (const [name, attempt] of Object.entries(attempts)) await expect(attempt(), name).rejects.toThrow(NotFoundError);
    expect((await getWeek(neighbours, TODAY)).days.flatMap(({ meals }) => meals)).toEqual([]);
    expect((await getWeek(neighbours, TODAY)).people.map(({ name }) => name)).toEqual(["Nora"]);
    expect(await getPlannedLines(neighbours, { from: YESTERDAY })).toEqual([]);
    expect(await getWeek(home, TODAY)).toEqual(before);
  });

  test("is not touched by new goals", async () => {
    const theirs = await plan(neighbours, { date: TODAY, recipeId: await newDish(neighbours, []), eaters: [neighbours.personId] });
    await setGoalVisibility(asAdmin(), anna, false);
    await saveGoals(asAdmin(), anna, { ...NO_GOALS, kcal: 1000 });
    expect(await sharesOf(theirs)).toEqual({ [neighbours.personId]: 10_000 });
  });
});
