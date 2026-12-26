import { eq, sql } from "drizzle-orm";
import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { addDays, timeInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { createFood, lockFoods } from "@/server/foods";
import type { MealInput } from "@/server/meal-input";
import { foodsOf, giveBack, markCooked, settlePastMeals } from "@/server/meal-settling";
import { leaveMeals } from "@/server/meal-shares";
import { setMealStatus } from "@/server/meal-status";
import { deleteMeal, getWeek, HasLeftoversError, MealSettledError, NotEnoughLeftError, saveMeal } from "@/server/plan";
import { getRecipe, saveIngredient } from "@/server/recipes";
import { getStock, recordChange, setTracking } from "@/server/stock";
import { startDatabase, untilBlocked, whileLocked } from "./auth-helpers";
import { grams, line, mealOf, newDish, newHousehold, newPerson, outcome, plan, sharesOf } from "./plan-helpers";
import { clock, gramsOf, ledgerOf, storedMeal } from "./stock-helpers";

// A Wednesday. Its week goes on into the next year.
const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW] = [addDays(TODAY, -1), addDays(TODAY, 1)];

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
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  anna = home.personId;
  beat = await newPerson(home, "Beat");
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
  chicken = await createFood(home, { name: "Poulet", section: "fleisch_fisch", per100g: { kcal: 110, protein: 23, fat: 2, carbs: 0 } });
  // For two people, 1140 kcal
  dish = await newDish(home, [grams(200, rice), grams(400, chicken)]);
  return () => void vi.useRealTimers();
});

const check = (foodId: string, amount: number) => recordChange(home, { reason: "check", foodId, grams: amount });
const dinner = (date = TODAY, more = {}) => plan(home, { date, recipeId: dish, eaters: [anna, beat], ...more });
const leftover = (sourceMealId: string, date = TOMORROW): MealInput => ({
  type: "leftover", date, slot: "mittagessen", sourceMealId, shares: { [anna]: 2000 },
});
const note = (date = TODAY): MealInput => ({ type: "note", date, slot: "abendessen", text: "Pizzeria", eaters: [anna] });
const kcalOf = async (date: string, personId: string) =>
  (await getWeek(home, date)).days.find((day) => day.date === date)!.totals.find((total) => total.personId === personId)!.total.macros.kcal;

async function countQueries(work: () => Promise<unknown>): Promise<number> {
  const queries = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
  try {
    await work();
    return queries.mock.calls.length;
  } finally {
    queries.mockRestore();
  }
}

describe("a day that is over", () => {
  test.each([
    ["an ordinary day", "2027-02-10"],
    ["the day before the clocks go forward", "2027-03-27"],
    ["the day on which the clocks go forward", "2027-03-28"],
    ["the day on which the clocks go back", "2027-10-31"],
    ["the last day of the year", "2026-12-31"],
  ])("ends at midnight in Zurich: %s", async (_name, date) => {
    clock(date, "12:00");
    const id = await dinner(date);
    clock(date, "23:59");
    await settlePastMeals(home);
    expect(await storedMeal(id)).toMatchObject({ status: "planned", snapshot: null });
    expect(await ledgerOf(home)).toEqual([]);
    clock(addDays(date, 1), "00:00");
    await settlePastMeals(home);
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", version: 1 });
    expect((await ledgerOf(home)).map(({ at }) => at)).toEqual([timeInZurich(date, "21:00"), timeInZurich(date, "21:00")]);
  });

  test.each([TODAY, "2026-12-31", "2027-03-27", "2027-03-28", "2027-10-31"])(
    "changes no stock, which is right from the usual end of dinner on: %s",
    async (date) => {
      clock(date, "08:00");
      await check(rice, 500);
      await dinner(date);
      const seen = [];
      for (const [day, time] of [[date, "20:59"], [date, "21:30"], [date, "23:59"], [addDays(date, 1), "00:01"]] as const) {
        clock(day, time);
        seen.push(await getStock(home));
      }
      expect(seen[0]!.get(rice)!.grams).toBe(500);
      expect(seen[1]!.get(rice)).toEqual({ grams: 300, state: null, confirmedAt: timeInZurich(date, "08:00"), doubtful: false });
      // Nobody has ever said how much chicken there is.
      expect(seen[1]!.get(chicken)).toEqual({ grams: 0, state: null, confirmedAt: null, doubtful: true });
      expect(seen[2]).toEqual(seen[1]);
      expect(seen[3]).toEqual(seen[1]);
      expect(await ledgerOf(home)).toHaveLength(3);
    },
  );

  test("takes one row per meal and food off the stock, scaled to what was cooked", async () => {
    const oil = await createFood(home, { name: "Öl", section: "gewuerze_oel", per100g: { kcal: 900, protein: 0, fat: 100, carbs: 0 } });
    const recipeId = await newDish(home, [
      grams(200, rice), grams(50, rice), line("1 Bund Reis", { foodId: rice }), grams(20, oil), line("Salz", { status: "to_taste", foodId: chicken }),
      line("Backpapier", { status: "ignored" }), line("etwas", { status: "unresolved", foodId: chicken }),
    ]);
    const source = await plan(home, { date: TODAY, recipeId, eaters: [anna], servingsToCook: 3 });
    const snack = await saveMeal(home, { type: "food", date: TODAY, slot: "snack", foodId: chicken, gramsByPerson: { [anna]: 30, [beat]: 45.5 } });
    await saveMeal(home, leftover(source));
    await saveMeal(home, note());
    clock(addDays(TODAY, 2), "09:00");
    await settlePastMeals(home);
    expect((await db.select().from(plannedMeal)).map(({ status }) => status)).toEqual(Array(4).fill("cooked"));
    const written = (await ledgerOf(home)).map(({ mealId, foodId, grams: amount, at, mode, reason, voidedAt }) => ({ mealId, foodId, amount, at, mode, reason, voidedAt }));
    const common = { mode: "delta", reason: "cooked", voidedAt: null };
    expect(written).toHaveLength(2);
    expect(written).toEqual(expect.arrayContaining([
      { ...common, mealId: source, foodId: rice, amount: -375, at: timeInZurich(TODAY, "21:00") },
      { ...common, mealId: snack, foodId: chicken, amount: -75.5, at: timeInZurich(TODAY, "17:00") },
    ]));
  });

  test("keeps the figures of the recipe as it was then", async () => {
    await check(rice, 1000);
    const id = await dinner();
    const setRice = async (amount: number) => {
      const [first] = (await getRecipe(home, dish)).ingredients;
      await saveIngredient(home, dish, { ...first!, quantity: { min: amount, max: amount } });
    };
    await setRice(400);
    clock(TOMORROW, "08:00");
    expect(await kcalOf(TODAY, anna)).toBeCloseTo((1400 + 440) / 2);
    await setRice(100);
    expect(await kcalOf(TODAY, anna)).toBeCloseTo((1400 + 440) / 2);
    expect(await gramsOf(home, rice)).toBe(600);
    expect((await storedMeal(id))!.snapshot).toMatchObject({ [anna]: { missing: 0 }, [beat]: { missing: 0 } });
  });

  test("still counts for somebody who has been removed since, unlike the meals to come", async () => {
    await check(rice, 1000);
    await dinner();
    const [early, coming] = [await dinner(TOMORROW), await dinner(addDays(TODAY, 2))];
    clock(TOMORROW, "08:00");
    await setMealStatus(home, early, "cooked");
    await db.transaction(async (tx) => {
      await tx.update(person).set({ removedAt: new Date() }).where(eq(person.id, beat));
      await leaveMeals(tx, home.householdId, beat);
    });
    expect([await kcalOf(TODAY, beat), await kcalOf(TOMORROW, beat)]).toEqual([expect.closeTo(570), expect.closeTo(570)]);
    expect(await gramsOf(home, rice)).toBe(600);
    clock(addDays(TODAY, 3), "08:00");
    expect((await mealOf(home, coming, addDays(TODAY, 2))).eaters.map(({ personId }) => personId)).toEqual([anna]);
    expect(Object.keys((await storedMeal(coming))!.snapshot!)).toEqual([anna]);
    // What was planned to be cooked was cooked, whoever is there.
    expect(await gramsOf(home, rice)).toBe(400);
  });

  test("can be planned afterwards, and counts unless somebody has checked since", async () => {
    clock(addDays(TODAY, -3), "08:00");
    await check(rice, 500);
    await check(chicken, 1000);
    clock(TODAY, "08:00");
    await check(chicken, 700);
    const id = await dinner(YESTERDAY);
    expect(await mealOf(home, id, YESTERDAY)).toMatchObject({ status: "cooked" });
    expect((await ledgerOf(home)).at(-1)).toMatchObject({ mealId: id, at: timeInZurich(YESTERDAY, "21:00") });
    expect([await gramsOf(home, rice), await gramsOf(home, chicken)]).toEqual([300, 700]);
  });

  test("concerns only the own household", async () => {
    const theirs = await saveMeal(neighbours, { ...note(YESTERDAY), eaters: [neighbours.personId] } as MealInput);
    const own = await dinner(YESTERDAY);
    const log = vi.spyOn(console, "error");
    await settlePastMeals(home);
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
    expect([await storedMeal(own), await storedMeal(theirs)]).toMatchObject([{ status: "cooked" }, { status: "planned" }]);
    expect(await getStock(neighbours)).toEqual(new Map());
  });
});

describe("settling", () => {
  test("goes by the moment that the caller gives", async () => {
    await dinner();
    await settlePastMeals(home, timeInZurich(TOMORROW, "08:00"));
    expect((await ledgerOf(home)).map(({ at }) => at)).toEqual(Array(2).fill(timeInZurich(TODAY, "21:00")));
  });

  test("while somebody reads the stock counts the meal once", async () => {
    await check(rice, 500);
    const id = await dinner();
    clock(TODAY, "21:30");
    let stock = getStock(home, []);
    // The reader has seen the planned meal and waits for the ledger, into which another request settles it.
    await whileLocked(sql`lock table stock_change in access exclusive mode`, async (waiting, tx) => {
      stock = getStock(home);
      await waiting(1);
      await tx.execute(sql`
        insert into stock_change (household_id, food_id, meal_id, at, mode, reason, grams)
        values (${home.householdId}, ${rice}, ${id}, ${timeInZurich(TODAY, "21:00").toISOString()}, 'delta', 'cooked', -200)`);
      await tx.execute(sql`update planned_meal set status = 'cooked', snapshot = '{}', cooked_at = now()`);
    });
    expect((await stock).get(rice)!.grams).toBe(300);
    expect(await gramsOf(home, rice)).toBe(300);
  });

  test("again, or twice at once, deducts once", async () => {
    await check(rice, 1000);
    await dinner();
    clock(TOMORROW, "08:00");
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [getWeek(home, TODAY), getStock(home)];
      await waiting(2);
    });
    const [, stock] = await Promise.all(results);
    expect((stock as Awaited<ReturnType<typeof getStock>>).get(rice)!.grams).toBe(800);
    await settlePastMeals(home);
    expect(await ledgerOf(home)).toHaveLength(3);
  });

  test("costs one query and waits for nobody when nothing is due", async () => {
    await dinner();
    await setMealStatus(home, await dinner(YESTERDAY), "cooked");
    await whileLocked(sql`select 1 from planned_meal, food_pref, stock_change for update`, async () => {
      expect(await countQueries(() => settlePastMeals(home))).toBe(1);
    });
  });

  test("after two months without anybody, goes in batches with a fixed number of queries", async () => {
    await check(rice, 100_000);
    clock("2026-11-01", "08:00");
    const single = { slot: "snack", type: "food", foodId: rice, gramsByPerson: { [anna]: 10 } } as const;
    const eat = (count: number, date: string) => Promise.all(Array.from({ length: count }, () => saveMeal(home, { ...single, date })));
    for (let day = 0; day < 50; day++) {
      const date = addDays("2026-11-01", day);
      await Promise.all([dinner(date), dinner(date)]);
      await eat(2, date);
    }
    clock("2026-12-31", "08:00");
    const many = await countQueries(() => settlePastMeals(home));
    const stored = await db.select().from(plannedMeal);
    expect(stored.filter(({ status, snapshot }) => status === "cooked" && snapshot !== null)).toHaveLength(200);
    // 100 dinners with two foods, 100 snacks and the check.
    expect(await ledgerOf(home)).toHaveLength(200 + 100 + 1);

    const ofBatch = async (count: number) => {
      await dinner(YESTERDAY);
      await eat(count - 1, YESTERDAY);
      return countQueries(() => settlePastMeals(home));
    };
    const [one, full] = [await ofBatch(2), await ofBatch(25)];
    expect(full).toBe(one);
    // One look more than there are batches.
    expect(many).toBe(8 * (one - 1) + 1);
    expect(one).toBeLessThanOrEqual(15);
  });

  test("that fails for one meal settles the others, and tries that one again only after a while", async () => {
    await check(rice, 5000);
    const bad = await dinner(TODAY, { servingsToCook: 20 });
    const good = [await dinner(), await dinner(), await saveMeal(home, note())];
    clock(TOMORROW, "08:00");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(sql`alter table stock_change add constraint broken check (grams > -1000) not valid`);
    try {
      await settlePastMeals(home);
      expect(await storedMeal(bad)).toMatchObject({ status: "planned" });
      for (const id of good) expect(await storedMeal(id)).toMatchObject({ status: "cooked" });
      expect(log).toHaveBeenCalledTimes(1);
      expect(await gramsOf(home, rice)).toBe(5000 - 2000 - 400);
      // New ones are not held up by it.
      const late = await dinner();
      await settlePastMeals(home);
      expect(await storedMeal(late)).toMatchObject({ status: "cooked" });
      expect(await countQueries(() => settlePastMeals(home))).toBe(1);
      expect(log).toHaveBeenCalledTimes(1);
    } finally {
      await db.execute(sql`alter table stock_change drop constraint broken`);
      log.mockRestore();
    }
    clock(TOMORROW, "08:11");
    expect(await gramsOf(home, rice)).toBe(5000 - 2000 - 600);
    expect(await storedMeal(bad)).toMatchObject({ status: "cooked" });
  });

  test("that fails is logged without personal data, and the week and the stock are shown", async () => {
    await check(rice, 500);
    const id = await dinner(TODAY);
    clock(TOMORROW, "08:00");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(sql`alter table stock_change add constraint broken check (reason <> 'cooked') not valid`);
    try {
      expect(await mealOf(home, id, TODAY)).toMatchObject({ status: "planned" });
      expect(await gramsOf(home, rice)).toBe(300);
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls.flat().join(" ")).toContain("broken");
      for (const secret of [id, anna, rice, home.householdId, "Reis", "Anna"]) expect(log.mock.calls.flat().join(" ")).not.toContain(secret);
    } finally {
      await db.execute(sql`alter table stock_change drop constraint broken`);
      log.mockRestore();
    }
    clock(TOMORROW, "09:00");
    expect(await mealOf(home, id, TODAY)).toMatchObject({ status: "cooked" });
    expect(await gramsOf(home, rice)).toBe(300);
  });

  test("uses a food as it is tracked at that moment, if somebody switches it meanwhile", async () => {
    await check(rice, 500);
    await check(chicken, 500);
    await dinner();
    clock(TOMORROW, "08:00");
    let settled: Promise<unknown> = Promise.resolve();
    // Settling has read the meal and waits for its foods.
    await whileLocked(sql`select 1 from food_pref for update`, async (waiting, tx) => {
      settled = settlePastMeals(home);
      await waiting(1);
      await tx.execute(sql`update food_pref set tracking = 'simple' where food_id = ${rice}`);
    });
    await settled;
    expect((await ledgerOf(home)).filter(({ reason }) => reason === "cooked").map(({ foodId }) => foodId)).toEqual([chicken]);
  });

  test("and switching a food at the same time wait for each other", async () => {
    await check(rice, 500);
    await dinner();
    clock(TOMORROW, "08:00");
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from food_pref for update`, async (waiting) => {
      results = [outcome(setTracking(home, rice, "simple"))];
      await waiting(1);
      results.push(outcome(getWeek(home, TODAY)));
      await waiting(2);
    });
    expect((await Promise.all(results))[0]).toBe("done");
    expect((await getStock(home, [rice])).get(rice)).toMatchObject({ state: "have", doubtful: false });
  });
});

describe("a meal marked as cooked", () => {
  test("before its usual end takes its food off at once, and not again at night", async () => {
    await check(rice, 500);
    const id = await dinner();
    const now = clock(TODAY, "18:30");
    await setMealStatus(home, id, "cooked");
    expect(await mealOf(home, id, TODAY)).toMatchObject({ status: "cooked", version: 1 });
    expect((await ledgerOf(home)).at(-1)).toMatchObject({ at: now });
    // A look into the cupboard after cooking has seen it already.
    clock(TODAY, "19:00");
    await check(chicken, 100);
    for (const [day, time] of [[TODAY, "19:00"], [TODAY, "21:30"], [TOMORROW, "08:00"]] as const) {
      clock(day, time);
      expect([await gramsOf(home, rice), await gramsOf(home, chicken)]).toEqual([300, 100]);
    }
  });

  test("after its usual end counts as of then", async () => {
    const id = await dinner();
    clock(TODAY, "21:15");
    await check(rice, 300);
    clock(TODAY, "22:00");
    await setMealStatus(home, id, "cooked");
    expect(await gramsOf(home, rice)).toBe(300);
  });

  test("twice, also from two phones at once, is cooked once", async () => {
    await check(rice, 500);
    const id = await dinner();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [1, 2].map(() => outcome(setMealStatus(home, id, "cooked")));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    const before = await ledgerOf(home);
    clock(TODAY, "13:00");
    await setMealStatus(home, id, "cooked");
    expect(await ledgerOf(home)).toEqual(before);
    expect(before).toHaveLength(3);
  });

  test("by one phone while another skips it: the last one counts", async () => {
    await check(rice, 500);
    const id = await dinner();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(setMealStatus(home, id, "cooked"))];
      await waiting(1);
      results.push(outcome(setMealStatus(home, id, "skipped")));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await storedMeal(id)).toMatchObject({ status: "skipped", snapshot: null });
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("in the night in which it would settle anyway is cooked once", async () => {
    await check(rice, 500);
    const id = await dinner();
    clock(TOMORROW, "00:00");
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      results = [outcome(setMealStatus(home, id, "cooked")), outcome(settlePastMeals(home))];
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await gramsOf(home, rice)).toBe(300);
    expect(await ledgerOf(home)).toHaveLength(3);
  });
});

test("deleting yesterday's dinner that nobody has read keeps what it used off the stock", async () => {
  await check(rice, 1000);
  const id = await dinner(TODAY);
  clock(TOMORROW, "08:00");
  await deleteMeal(home, id, { version: 1, withLeftovers: false });
  expect(await storedMeal(id)).toBeUndefined();
  expect(await gramsOf(home, rice)).toBe(800);
});

describe("a larger change around a meal", () => {
  test.each(["cooked", "planned"] as const)("that marks it as %s does not block settling, if it locks all foods at once", async (status) => {
    const [first, second] = [rice, chicken].sort() as [string, string];
    await dinner(YESTERDAY);
    const id = await saveMeal(home, { type: "food", date: TODAY, slot: "snack", foodId: second, gramsByPerson: { [anna]: 50 } });
    if (status === "planned") await db.transaction((tx) => markCooked(tx, home, [id]));
    // As the shopping list will do it: it needs more foods than the meal.
    let settled: Promise<unknown> = Promise.resolve();
    await db.transaction(async (tx) => {
      await tx.execute(sql`select 1 from planned_meal where id = ${id} for no key update`);
      const ofMeal = await foodsOf(tx, home, [id]);
      expect(ofMeal).toEqual([second]);
      await lockFoods(tx, home, [...ofMeal, first]);
      settled = settlePastMeals(home);
      await untilBlocked();
      if (status === "cooked") await markCooked(tx, home, [id]);
      else await giveBack(tx, home, id);
      await lockFoods(tx, home, [first, second]);
    });
    await settled;
    expect((await ledgerOf(home)).filter(({ voidedAt }) => !voidedAt)).toHaveLength(status === "cooked" ? 3 : 2);
  });
});

describe("going back", () => {
  test("takes people out who were removed since, as removing them would have", async () => {
    const cleo = await newPerson(home, "Cleo");
    const both = await dinner(TODAY, { eaters: [anna, cleo] });
    const tomorrow = await dinner(TOMORROW, { eaters: [anna, cleo], manualShares: { shares: { [anna]: 2000, [cleo]: 8000 }, guestShare: 0, leftoverShare: 0 } });
    const alone = await dinner(TODAY, { eaters: [cleo], servingsToCook: 1 });
    const kept = await dinner(TODAY, { eaters: [cleo], servingsToCook: 2 });
    const past = await dinner(YESTERDAY, { eaters: [anna, cleo] });
    await check(rice, 1000);
    for (const id of [both, tomorrow, alone, kept, past]) await setMealStatus(home, id, "cooked");
    await db.transaction(async (tx) => {
      await tx.update(person).set({ removedAt: new Date() }).where(eq(person.id, cleo));
      await leaveMeals(tx, home.householdId, cleo);
    });
    expect(await sharesOf(both)).toEqual({ [anna]: 5000, [cleo]: 5000 });
    for (const id of [both, tomorrow, alone, kept, past]) await setMealStatus(home, id, "planned");
    expect(await sharesOf(both)).toEqual({ [anna]: 5000 });
    expect(await sharesOf(tomorrow)).toEqual({ [anna]: 5000 });
    expect(await storedMeal(tomorrow)).toMatchObject({ status: "planned", version: 2, sharesByHand: false, leftoverShare: 5000 });
    expect(await storedMeal(alone)).toBeUndefined();
    // Something of it was to be left over.
    expect(await storedMeal(kept)).toMatchObject({ status: "planned", leftoverShare: 10_000 });
    expect(await sharesOf(past)).toEqual({ [anna]: 5000, [cleo]: 5000 });
    expect((await ledgerOf(home)).filter(({ mealId, reason, voidedAt }) => (mealId || reason === "cooked") && !voidedAt)).toEqual([]);
  });

  test.each([
    ["skipped", ["cooked"]], ["skipped", ["planned", "cooked"]], ["cooked", ["skipped"]], ["cooked", ["skipped", "cooked"]],
  ] as const)("takes them out whatever follows: %s, removed, then %j", async (before, after) => {
    const cleo = await newPerson(home, "Cleo");
    const byHand = { shares: { [anna]: 2000, [cleo]: 8000 }, guestShare: 0, leftoverShare: 0 };
    const [both, divided, alone, past] = [
      await dinner(TODAY, { eaters: [anna, cleo] }),
      await dinner(TODAY, { eaters: [anna, cleo], manualShares: byHand }),
      await dinner(TODAY, { eaters: [cleo], servingsToCook: 1 }),
      await dinner(YESTERDAY, { eaters: [anna, cleo], manualShares: byHand }),
    ];
    await check(rice, 1000);
    for (const id of [both, divided, alone, past]) await setMealStatus(home, id, before);
    await db.transaction(async (tx) => {
      await tx.update(person).set({ removedAt: new Date() }).where(eq(person.id, cleo));
      await leaveMeals(tx, home.householdId, cleo);
    });
    for (const id of [both, divided, past]) for (const status of after) await setMealStatus(home, id, status);
    await setMealStatus(home, alone, after[0]);
    const status = after.at(-1);
    for (const id of [both, divided]) {
      expect(await sharesOf(id)).toEqual({ [anna]: 5000 });
      expect(await storedMeal(id)).toMatchObject({ status, version: 2, sharesByHand: false, leftoverShare: 5000 });
    }
    expect(await storedMeal(alone)).toBeUndefined();
    expect(await sharesOf(past)).toEqual({ [anna]: 2000, [cleo]: 8000 });
    expect(await storedMeal(past)).toMatchObject({ status, version: 1 });
    const cooked = (await ledgerOf(home)).filter(({ mealId, reason, voidedAt }) => reason === "cooked" && mealId && !voidedAt);
    expect(new Set(cooked.map(({ mealId }) => mealId))).toEqual(new Set(status === "cooked" ? [both, divided, past] : []));
  });

  test("follows the goals and leftovers of now, also those of the dish that a leftover is from", async () => {
    const id = await dinner(TODAY, { servingsToCook: 4 });
    const rest = await saveMeal(home, leftover(id));
    for (const meal of [id, rest]) await setMealStatus(home, meal, "cooked");
    await db.update(person).set({ goalKcal: 3000 }).where(eq(person.id, beat));
    await db.update(person).set({ goalKcal: 1000 }).where(eq(person.id, anna));
    expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 2500 });
    await setMealStatus(home, id, "planned");
    expect(await sharesOf(id)).toEqual({ [anna]: 1250, [beat]: 3750 });
    await db.update(person).set({ goalKcal: 3000 }).where(eq(person.id, anna));
    await setMealStatus(home, rest, "planned");
    expect(await sharesOf(id)).toEqual({ [anna]: 2500, [beat]: 2500 });
  });

  test("many times leaves everything as if nobody had touched it", async () => {
    await check(rice, 500);
    const id = await dinner();
    await saveMeal(home, note());
    const before = { week: await getWeek(home, TODAY), stock: await getStock(home), meal: await storedMeal(id) };
    for (const status of ["cooked", "planned", "skipped", "cooked", "skipped", "planned", "cooked", "cooked", "planned", "planned"] as const) {
      await setMealStatus(home, id, status);
      expect(await gramsOf(home, rice), status).toBe(status === "cooked" ? 300 : 500);
    }
    expect({ week: await getWeek(home, TODAY), stock: await getStock(home), meal: await storedMeal(id) }).toEqual(before);
    expect((await ledgerOf(home)).filter(({ mealId, voidedAt }) => mealId && !voidedAt)).toEqual([]);
  });

  test("leaves what was voided before as it is", async () => {
    const id = await dinner();
    for (const [time, status] of [["13:00", "cooked"], ["14:00", "planned"], ["15:00", "cooked"], ["16:00", "skipped"]] as const) {
      clock(TODAY, time);
      await setMealStatus(home, id, status);
    }
    const voided = (await ledgerOf(home)).map(({ voidedAt }) => voidedAt);
    expect(voided).toEqual(["14:00", "14:00", "16:00", "16:00"].map((time) => timeInZurich(TODAY, time)));
  });

  test("gives nothing back that a later check has already counted", async () => {
    await check(rice, 500);
    const id = await dinner();
    clock(TODAY, "13:00");
    await setMealStatus(home, id, "cooked");
    clock(TODAY, "14:00");
    await check(rice, 320);
    await setMealStatus(home, id, "skipped");
    expect(await gramsOf(home, rice)).toBe(320);
  });

  test("skipping a past meal gives its food back, for good", async () => {
    await check(rice, 500);
    const id = await dinner();
    clock(TOMORROW, "08:00");
    expect([await gramsOf(home, rice), await kcalOf(TODAY, anna)]).toEqual([300, expect.closeTo(570)]);
    await setMealStatus(home, id, "skipped");
    expect([await gramsOf(home, rice), await kcalOf(TODAY, anna)]).toEqual([500, 0]);
    clock(addDays(TODAY, 5), "08:00");
    expect(await mealOf(home, id, TODAY)).toMatchObject({ status: "skipped" });
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("lets a settled meal be changed again, which is refused until then", async () => {
    await check(rice, 500);
    const id = await dinner();
    await setMealStatus(home, id, "cooked");
    const change = () => dinner(TODAY, { id, version: 1, servingsToCook: 4 });
    await expect(change()).rejects.toThrow(MealSettledError);
    await setMealStatus(home, id, "planned");
    await change();
    await setMealStatus(home, id, "cooked");
    expect(await gramsOf(home, rice)).toBe(100);
  });

  test("a past meal that is planned again is settled by whoever reads next, and can be changed before that", async () => {
    await check(rice, 500);
    const id = await dinner();
    clock(TOMORROW, "08:00");
    const change = () => dinner(TODAY, { id, version: 1, servingsToCook: 4 });
    expect(await gramsOf(home, rice)).toBe(300);
    await setMealStatus(home, id, "planned");
    expect(await mealOf(home, id, TODAY)).toMatchObject({ status: "cooked" });
    await expect(change()).rejects.toThrow(MealSettledError);
    await setMealStatus(home, id, "planned");
    await change();
    expect(await gramsOf(home, rice)).toBe(100);
  });
});

describe("leftovers of a dish that is skipped", () => {
  const withRest = () => dinner(TODAY, { servingsToCook: 4 });

  test("ask first, and then go with it, also one that was eaten", async () => {
    await check(rice, 500);
    const id = await withRest();
    const [eaten, planned] = [await saveMeal(home, leftover(id, TODAY)), await saveMeal(home, leftover(id))];
    await setMealStatus(home, id, "cooked");
    await setMealStatus(home, eaten, "cooked");
    await expect(setMealStatus(home, id, "skipped")).rejects.toMatchObject({ count: 2 });
    await expect(setMealStatus(home, id, "skipped")).rejects.toThrow(HasLeftoversError);
    expect([await storedMeal(id), await gramsOf(home, rice)]).toMatchObject([{ status: "cooked" }, 100]);
    await setMealStatus(home, id, "skipped", { removeLeftovers: true });
    expect([await storedMeal(eaten), await storedMeal(planned)]).toEqual([undefined, undefined]);
    expect([await storedMeal(id), await gramsOf(home, rice)]).toMatchObject([{ status: "skipped", snapshot: null }, 500]);
  });

  test("stay when the dish is cooked or planned again, and use no food themselves", async () => {
    await check(rice, 500);
    const id = await withRest();
    const rest = await saveMeal(home, leftover(id));
    for (const status of ["cooked", "planned", "cooked"] as const) await setMealStatus(home, id, status, { removeLeftovers: true });
    await setMealStatus(home, rest, "cooked");
    expect((await storedMeal(rest))!.snapshot).toMatchObject({ [anna]: { missing: 0 } });
    expect(await gramsOf(home, rice)).toBe(100);
    await setMealStatus(home, rest, "skipped");
    expect(await gramsOf(home, rice)).toBe(100);
  });

  test.each([
    ["the leftover", [expect.any(HasLeftoversError), "done"]],
    ["the skipping", ["done", expect.any(NotEnoughLeftError)]],
  ])("cannot be planned at the same moment, %s first", async (first, expected) => {
    const id = await withRest();
    const work = [() => setMealStatus(home, id, "skipped"), () => saveMeal(home, leftover(id))];
    const results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal for update`, async (waiting) => {
      for (const [i, index] of (first === "the leftover" ? [1, 0] : [0, 1]).entries()) {
        results[index] = outcome(work[index]!());
        await waiting(i + 1);
      }
    });
    expect(await Promise.all(results)).toEqual(expected);
  });
});

describe("deleting", () => {
  test("a cooked meal leaves its food eaten", async () => {
    await check(rice, 500);
    const id = await dinner();
    await setMealStatus(home, id, "cooked");
    const before = await getStock(home);
    await deleteMeal(home, id, { version: 1, withLeftovers: false });
    expect(await getStock(home)).toEqual(before);
    expect(before.get(rice)!.grams).toBe(300);
    expect((await ledgerOf(home)).map(({ mealId }) => mealId)).toEqual([null, null, null]);
    // Another meal with the same foods is not in the way of the orphans.
    await setMealStatus(home, await dinner(), "cooked");
    expect(await gramsOf(home, rice)).toBe(100);
  });

  test("a meal that was skipped first has given its food back", async () => {
    await check(rice, 500);
    const id = await dinner();
    for (const status of ["cooked", "skipped"] as const) await setMealStatus(home, id, status);
    await deleteMeal(home, id, { version: 1, withLeftovers: false });
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("a meal while it is being settled", async () => {
    await check(rice, 500);
    const id = await dinner();
    clock(TOMORROW, "08:00");
    let results: Promise<unknown>[] = [];
    // Settling has the meal and waits for the foods, the deletion waits for the meal.
    await whileLocked(sql`select 1 from food_pref for update`, async (waiting) => {
      results = [outcome(settlePastMeals(home))];
      await waiting(1);
      results.push(outcome(deleteMeal(home, id, { version: 1, withLeftovers: false })));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await gramsOf(home, rice)).toBe(300);
  });
});

describe("another household", () => {
  test("cannot mark a meal, and learns nothing from trying", async () => {
    const id = await dinner();
    for (const status of ["cooked", "skipped", "planned"] as const) {
      await expect(setMealStatus(neighbours, id, status, { removeLeftovers: true })).rejects.toThrow(NotFoundError);
    }
    await expect(setMealStatus(home, crypto.randomUUID(), "cooked")).rejects.toThrow(NotFoundError);
    expect(await storedMeal(id)).toMatchObject({ status: "planned" });
  });
});

test("what is no status or no ID is refused", async () => {
  const id = await dinner();
  await expect(setMealStatus(home, id, "eaten" as never)).rejects.toThrow(ZodError);
  await expect(setMealStatus(home, "x", "cooked")).rejects.toThrow(ZodError);
  await setMealStatus(home, id.toUpperCase(), "cooked");
  expect(await storedMeal(id)).toMatchObject({ status: "cooked" });
});
