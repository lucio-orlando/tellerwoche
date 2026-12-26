import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { addDays } from "@/domain/dates";
import { startsTicked } from "@/domain/taking-over";
import { correctMeal } from "@/server/correct-meal";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError } from "@/server/errors";
import type { MealInput } from "@/server/meal-input";
import { deleteMeal, getWeek, saveMeal } from "@/server/plan";
import { saveGoals } from "@/server/people";
import { archiveRecipe } from "@/server/recipes";
import { getEarlierWeek, hasEarlierMeals, takeOver, type TakeOverInput, undoTakeOver } from "@/server/take-over";
import { startDatabase, whileLocked } from "./auth-helpers";
import { expectRight, newList, readList } from "./list-helpers";
import { mark, newDish, newHousehold, newPerson, outcome, sharesOf } from "./plan-helpers";
import { clock, newKitchen, storedMeal } from "./stock-helpers";

/** A Sunday evening, and the week that is planned then. */
const SUNDAY = "2026-12-27";
const MONDAY = "2026-12-28";
const BEFORE = "2026-12-21";
const next = (weekday: number) => addDays(MONDAY, weekday);

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;
let home: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(BEFORE, "08:00");
  await db.delete(household);
  kitchen = await newKitchen();
  home = kitchen.home;
  return () => void vi.useRealTimers();
});

type RecipeMeal = Extract<MealInput, { type: "recipe" }>;
/** A dinner for Anna and Beat in the week before, unless said otherwise. */
const cook = (weekday: number, more: Partial<RecipeMeal> = {}) =>
  saveMeal(home, {
    type: "recipe", date: addDays(BEFORE, weekday), slot: "abendessen", recipeId: kitchen.dish, servingsToCook: 2,
    eaters: [kitchen.anna, kitchen.beat], guests: 0, ...more,
  });
const rest = (sourceMealId: string, weekday: number, shares: Record<string, number>) =>
  saveMeal(home, { type: "leftover", date: addDays(BEFORE, weekday), slot: "mittagessen", sourceMealId, shares });

type Options = { also?: string[]; without?: string[]; weeksAgo?: number; monday?: string; ctx?: MemberCtx };
/** What the sheet sends if somebody presses the button right away, or has ticked something else before. */
async function whatIsSent({ also = [], without = [], weeksAgo = 1, monday = MONDAY, ctx = home }: Options = {}): Promise<TakeOverInput> {
  const { meals } = (await getEarlierWeek(ctx, { monday, weeksAgo }))!;
  const chosen = meals.filter((meal) => (startsTicked(meal) && !without.includes(meal.id)) || also.includes(meal.id));
  return { monday, weeksAgo, meals: chosen.map(({ id, version, beside }) => ({ from: id, version, beside, id: crypto.randomUUID() })) };
}
const takeAll = async (options?: Options) => takeOver(options?.ctx ?? home, await whatIsSent(options));
const mealsOf = async (monday = MONDAY) => (await getWeek(home, monday)).days.flatMap(({ meals }) => meals);
const inShort = async (monday?: string) => (await mealsOf(monday)).map(({ date, slot, title }) => `${date} ${slot} ${title}`);
const countMeals = () => db.$count(plannedMeal);
const versionOf = async (id: string) => (await storedMeal(id))!.version;
const goal = (kcal: number | null) => ({ kcal, protein: null, fat: null, carbs: null });
const setGoal = (personId: string, kcal: number) => db.update(person).set({ goalKcal: kcal }).where(eq(person.id, personId));

describe("the week to take from", () => {
  test("is the last one with meals, and names all others with some", async () => {
    clock("2026-12-01", "08:00");
    await cook(-7);
    await cook(-20);
    await cook(-50);
    clock(SUNDAY, "18:00");
    // Between them, nobody has planned anything, or it did not take place.
    const skipped = await cook(0);
    await mark(home, skipped, "skipped");
    const week = (await getEarlierWeek(home, { monday: MONDAY }))!;
    expect(week).toMatchObject({ weeksAgo: 2, weeks: [2, 4] });
    expect(week.meals).toHaveLength(1);
    expect(await getEarlierWeek(home, { monday: MONDAY, weeksAgo: 4 })).toMatchObject({ weeksAgo: 4 });
  });

  test("is one of the last eight, and there can be none", async () => {
    clock("2026-11-01", "08:00");
    await saveMeal(home, { type: "note", date: "2026-11-01", slot: "snack", text: "Kuchen", eaters: [] });
    clock(SUNDAY, "18:00");
    expect(await hasEarlierMeals(home, MONDAY)).toBe(false);
    expect(await getEarlierWeek(home, { monday: MONDAY })).toBeNull();
    // The Sunday of the eighth week before this one.
    expect(await hasEarlierMeals(home, "2026-12-21")).toBe(true);
    expect(await getEarlierWeek(home, { monday: "2026-12-21" })).toMatchObject({ weeks: [8] });
    await expect(getEarlierWeek(home, { monday: MONDAY, weeksAgo: 9 })).rejects.toThrow(ZodError);
    await expect(getEarlierWeek(home, { monday: MONDAY, weeksAgo: 0 })).rejects.toThrow(ZodError);
  });

  test("tells what there was, and nothing about who ate how much or what they aim for", async () => {
    await db.update(person).set({ goalKcal: 23_471, goalsVisible: false }).where(eq(person.id, kitchen.beat));
    const dish = await cook(0, { servingsToCook: 4 });
    const left = await rest(dish, 1, { [kitchen.beat]: 2500 });
    clock(SUNDAY, "18:00");
    const week = (await getEarlierWeek(home, { monday: MONDAY }))!;
    expect(week.meals).toEqual([
      { id: dish, version: 1, title: "Reispfanne", date: MONDAY, slot: "abendessen", obstacle: null, beside: 0, wasSkipped: false, dishId: null },
      { id: left, version: 1, title: "Reispfanne", date: next(1), slot: "mittagessen", obstacle: null, beside: 0, wasSkipped: false, dishId: dish },
    ]);
  });

  test("of another household stays unknown", async () => {
    await cook(0);
    const others = await newHousehold("Clara");
    expect(await getEarlierWeek(others, { monday: MONDAY })).toBeNull();
    expect(await hasEarlierMeals(others, MONDAY)).toBe(false);
    const sent = await whatIsSent();
    await expect(takeOver(others, sent)).rejects.toThrow(ConflictError);
    expect(await countMeals()).toBe(1);
  });
});

describe("taking over a week", () => {
  test("plans recipes, foods, notes and leftovers again, Monday to Monday", async () => {
    const dish = await cook(0, { servingsToCook: 5, guests: 1 });
    await rest(dish, 2, { [kitchen.anna]: 2000, [kitchen.beat]: 1500 });
    await saveMeal(home, { type: "food", date: addDays(BEFORE, 3), slot: "snack", foodId: kitchen.rice, gramsByPerson: { [kitchen.anna]: 80 } });
    await saveMeal(home, { type: "note", date: addDays(BEFORE, 6), slot: "fruehstueck", text: "Brunch bei Oma", eaters: [kitchen.beat] });
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    expect(await takeOver(home, sent)).toEqual(sent.meals.map(({ id }) => id));
    expect(await inShort()).toEqual([
      `${MONDAY} abendessen Reispfanne`, `${next(2)} mittagessen Reispfanne`, `${next(3)} snack Reis`, `${next(6)} fruehstueck Brunch bei Oma`,
    ]);
    const [again, left, food, note] = (await mealsOf()) as [Awaited<ReturnType<typeof mealsOf>>[number], ...Awaited<ReturnType<typeof mealsOf>>];
    expect(again).toMatchObject({ status: "planned", version: 1, servingsToCook: 5, guests: 1, sharesByHand: false, guestShare: 2000, leftoverShare: 4000, leftoverTaken: 3500 });
    expect(left).toMatchObject({ type: "leftover", source: { mealId: again.id, date: MONDAY } });
    expect(await sharesOf(left!.id)).toEqual({ [kitchen.anna]: 2000, [kitchen.beat]: 1500 });
    expect(food!.eaters).toEqual([{ personId: kitchen.anna, share: null, grams: 80 }]);
    expect(note!.eaters.map(({ personId }) => personId)).toEqual([kitchen.beat]);
    // The earlier week is as it was.
    expect((await mealsOf(BEFORE)).map(({ version }) => version)).toEqual([1, 1, 1, 1]);
  });

  test("divides by the goals of today, and leaves what somebody has divided", async () => {
    const automatic = await cook(0);
    const manualShares = { shares: { [kitchen.anna]: 7000, [kitchen.beat]: 3000 }, guestShare: 0, leftoverShare: 0 };
    await cook(1, { manualShares });
    expect(await sharesOf(automatic)).toEqual({ [kitchen.anna]: 5000, [kitchen.beat]: 5000 });
    clock(SUNDAY, "18:00");
    await setGoal(kitchen.anna, 1500);
    await setGoal(kitchen.beat, 2500);
    const [first, second] = await takeAll();
    expect(await sharesOf(first!)).toEqual({ [kitchen.anna]: 3750, [kitchen.beat]: 6250 });
    expect(await sharesOf(second!)).toEqual(manualShares.shares);
    expect(await storedMeal(first!)).toMatchObject({ sharesByHand: false });
    expect(await storedMeal(second!)).toMatchObject({ sharesByHand: true });
    // From here on, only the first one follows them.
    await setGoal(kitchen.anna, 2500);
    const { splitAgain } = await import("@/server/meal-shares");
    await db.transaction((tx) => splitAgain(tx, home.householdId, kitchen.anna));
    expect(await sharesOf(first!)).toEqual({ [kitchen.anna]: 5000, [kitchen.beat]: 5000 });
    expect(await sharesOf(second!)).toEqual(manualShares.shares);
  });

  test("leaves out whoever is gone, and what was only for them", async () => {
    const mia = await newPerson(home, "Mia");
    const all = [kitchen.anna, kitchen.beat, mia];
    const both = await cook(0, { eaters: all, servingsToCook: 3 });
    const byHand = await cook(1, {
      eaters: all, servingsToCook: 3, manualShares: { shares: { [kitchen.anna]: 5000, [kitchen.beat]: 3000, [mia]: 2000 }, guestShare: 0, leftoverShare: 0 },
    });
    await cook(2, { eaters: [mia], servingsToCook: 1 });
    clock(SUNDAY, "18:00");
    await db.update(person).set({ removedAt: new Date() }).where(eq(person.id, mia));
    const week = (await getEarlierWeek(home, { monday: MONDAY }))!;
    expect(week.meals.map(({ obstacle }) => obstacle)).toEqual([null, null, "nobody"]);
    const [first, second] = await takeAll();
    expect([both, byHand]).not.toContain(first);
    // As much is cooked as before, so something is left over now.
    expect(Object.keys(await sharesOf(first!)).toSorted()).toEqual([kitchen.anna, kitchen.beat].toSorted());
    const { servingsToCook, leftoverShare } = (await storedMeal(first!))!;
    expect(servingsToCook).toBe(3);
    expect(leftoverShare).toBeCloseTo(3333, -1);
    expect(await sharesOf(second!)).toEqual({ [kitchen.anna]: 5000, [kitchen.beat]: 3000 });
    expect(await storedMeal(second!)).toMatchObject({ leftoverShare: 2000, sharesByHand: true });
  });

  test("leaves out days that are over, archived recipes and leftovers without their dish", async () => {
    const dish = await cook(0, { servingsToCook: 4 });
    await rest(dish, 3, { [kitchen.anna]: 2500 });
    const other = await newDish(home, [], { title: "Altes Gericht" });
    await cook(4, { recipeId: other });
    await cook(5);
    clock(next(2), "12:00");
    await archiveRecipe(home, other);
    const week = (await getEarlierWeek(home, { monday: MONDAY }))!;
    expect(week.meals.map(({ obstacle }) => obstacle)).toEqual(["past", "noDish", "archived", null]);
    await takeAll();
    expect(await inShort()).toEqual([`${next(5)} abendessen Reispfanne`]);
  });

  test("takes a leftover along that is a rounded point larger than what is left now", async () => {
    await setGoal(kitchen.anna, 1500);
    await setGoal(kitchen.beat, 3000);
    const dish = await cook(0, { servingsToCook: 3 });
    const { leftoverShare } = (await storedMeal(dish))!;
    await rest(dish, 1, { [kitchen.anna]: leftoverShare! });
    // As if the goals had been such that the point had gone to what was left over.
    await db.execute(sql`update meal_share set share = 3334 where share = ${leftoverShare} and meal_id <> ${dish}`);
    clock(SUNDAY, "18:00");
    const [again, left] = await takeAll();
    expect(await storedMeal(again!)).toMatchObject({ leftoverShare: 3333 });
    expect(await sharesOf(left!)).toEqual({ [kitchen.anna]: 3333 });
  });

  test("leaves out a skipped leftover whose dish was moved to a later day, and takes the rest", async () => {
    const dish = await cook(0, { servingsToCook: 4 });
    const left = await rest(dish, 1, { [kitchen.anna]: 2500 });
    await mark(home, left, "skipped");
    await saveMeal(home, {
      id: dish, version: await versionOf(dish), type: "recipe", date: addDays(BEFORE, 3), slot: "abendessen", recipeId: kitchen.dish,
      eaters: [kitchen.anna, kitchen.beat], guests: 0, servingsToCook: 4,
    });
    clock(SUNDAY, "18:00");
    const { meals } = (await getEarlierWeek(home, { monday: MONDAY }))!;
    expect(meals.map(({ id, obstacle }) => [id, obstacle])).toEqual([[left, "tooEarly"], [dish, null]]);
    // Even if somebody has ticked everything that there is.
    await takeOver(home, await whatIsSent({ also: meals.filter(({ obstacle }) => !obstacle).map(({ id }) => id) }));
    expect(await inShort()).toEqual([`${next(3)} abendessen Reispfanne`]);
  });

  test("leaves out a leftover of which rounding leaves nothing", async () => {
    const dish = await cook(0, { manualShares: { shares: { [kitchen.anna]: 5000, [kitchen.beat]: 4999 }, guestShare: 0, leftoverShare: 1 } });
    await rest(dish, 1, { [kitchen.anna]: 1 });
    // As if the app had divided it, by other goals.
    await db.update(plannedMeal).set({ sharesByHand: false }).where(eq(plannedMeal.id, dish));
    clock(SUNDAY, "18:00");
    expect((await getEarlierWeek(home, { monday: MONDAY }))!.meals.map(({ obstacle }) => obstacle)).toEqual([null, "notEnough"]);
    await takeAll();
    expect(await inShort()).toEqual([`${MONDAY} abendessen Reispfanne`]);
  });

  test("reaches the shopping list at once", async () => {
    await cook(0);
    await cook(1, { servingsToCook: 4 });
    clock(SUNDAY, "18:00");
    await newList(home, next(6));
    expect(await readList(home)).toEqual([]);
    const taken = await takeAll();
    expect(await readList(home)).toEqual(["Poulet 1200", "Reis 600"]);
    await expectRight(home);
    await undoTakeOver(home, taken);
    expect(await readList(home)).toEqual([]);
    await expectRight(home);
  });

  test("keeps the order of two meals in the same place", async () => {
    for (const text of ["Suppe", "Salat", "Kuchen", "Kaffee"]) {
      await saveMeal(home, { type: "note", date: BEFORE, slot: "mittagessen", text, eaters: [] });
      clock(BEFORE, "09:00");
      await db.update(plannedMeal).set({ createdAt: sql`${plannedMeal.createdAt} - interval '1 hour'` });
    }
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    const ids = sent.meals.map(({ id }) => id).toSorted();
    await takeOver(home, { ...sent, meals: sent.meals.map((meal, i) => ({ ...meal, id: ids[i]! })) });
    expect((await mealsOf()).map(({ title }) => title)).toEqual((await mealsOf(BEFORE)).map(({ title }) => title));
  });

  test("is all or nothing", async () => {
    await cook(0);
    await cook(1);
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    const [first, second] = sent.meals;
    const others = await newHousehold("Clara");
    const taken = await saveMeal(others, { type: "note", date: MONDAY, slot: "snack", text: "Kuchen", eaters: [] });
    // Somebody else has this ID, which only turns out once the first meal is written.
    await expect(takeOver(home, { ...sent, meals: [first!, { ...second!, id: taken }] })).rejects.toThrow(ConflictError);
    expect(await inShort()).toEqual([]);
  });

  test("is checked before", async () => {
    await cook(0);
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    const [meal] = sent.meals;
    const refused = async (change: Partial<TakeOverInput>) => expect(await outcome(takeOver(home, { ...sent, ...change }))).toBeInstanceOf(ZodError);
    await refused({ meals: [] });
    await refused({ meals: Array.from({ length: 151 }, () => ({ ...meal!, from: crypto.randomUUID(), id: crypto.randomUUID() })) });
    // The same meal twice.
    await refused({ meals: [meal!, { ...meal!, id: crypto.randomUUID() }] });
    await refused({ monday: next(1) });
    await refused({ monday: "2030-01-07" });
    await refused({ weeksAgo: 9 });
    expect(await countMeals()).toBe(1);
  });
});

describe("a place where something is planned already", () => {
  test("is only used if somebody has ticked that", async () => {
    const earlier = await cook(0);
    await cook(1);
    clock(SUNDAY, "18:00");
    await saveMeal(home, { type: "note", date: MONDAY, slot: "abendessen", text: "Fondue", eaters: [] });
    await takeAll();
    expect(await inShort()).toEqual([`${MONDAY} abendessen Fondue`, `${next(1)} abendessen Reispfanne`]);
    const also = await whatIsSent({ also: [earlier] });
    expect(also.meals).toEqual([expect.objectContaining({ from: earlier, beside: 1 })]);
    await takeOver(home, also);
    expect((await inShort()).filter((meal) => meal.startsWith(MONDAY))).toHaveLength(2);
  });

  test("only since the sheet was opened: nothing happens, and the next look shows it", async () => {
    const earlier = await cook(0);
    await cook(1);
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    await saveMeal(home, { type: "note", date: MONDAY, slot: "abendessen", text: "Fondue", eaters: [] });
    await expect(takeOver(home, sent)).rejects.toThrow(ConflictError);
    expect(await inShort()).toEqual([`${MONDAY} abendessen Fondue`]);
    expect((await getEarlierWeek(home, { monday: MONDAY }))!.meals.find(({ id }) => id === earlier)).toMatchObject({ beside: 1 });
  });
});

describe("a meal that changes between the look and the press", () => {
  let first: string;
  let sent: TakeOverInput;
  beforeEach(async () => {
    first = await cook(0, { servingsToCook: 4 });
    await rest(first, 1, { [kitchen.anna]: 2500 });
    clock(SUNDAY, "18:00");
    await getWeek(home, BEFORE);
    sent = await whatIsSent();
  });
  const isRefused = async () => {
    await expect(takeOver(home, sent)).rejects.toThrow(ConflictError);
    expect(await inShort()).toEqual([]);
  };

  test("because somebody deletes it", async () => {
    await deleteMeal(home, first, { version: 1, withLeftovers: true });
    await isRefused();
  });

  test("because it has become something else", async () => {
    const other = await newDish(home, [], { title: "Eintopf" });
    await correctMeal(home, {
      id: first, version: 1, type: "recipe", date: BEFORE, slot: "abendessen", recipeId: other, eaters: [kitchen.anna, kitchen.beat], guests: 0, servingsToCook: 4,
    });
    await isRefused();
  });

  test("because somebody marks it", async () => {
    await mark(home, first, "skipped", { removeLeftovers: true });
    await isRefused();
  });

  test("because its recipe is archived", async () => {
    await archiveRecipe(home, kitchen.dish);
    await isRefused();
  });

  test("because nobody of those who ate is left", async () => {
    await db.update(person).set({ removedAt: new Date() }).where(eq(person.id, kitchen.anna));
    await isRefused();
  });

  test("because the day is over by now", async () => {
    clock(next(1), "00:01");
    await isRefused();
  });

  test("a leftover without its dish is refused, too", async () => {
    sent = { ...sent, meals: sent.meals.filter(({ from }) => from !== first) };
    expect(sent.meals).toHaveLength(1);
    await isRefused();
  });
});

describe("the same request", () => {
  test("again after a lost answer plans nothing twice, and gives the same answer", async () => {
    const dish = await cook(0, { servingsToCook: 4 });
    await rest(dish, 1, { [kitchen.anna]: 2500 });
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    const taken = await takeOver(home, sent);
    // Somebody has changed one of them meanwhile. It stays as it is.
    const change = { id: taken[0]!, version: 1, type: "recipe" as const, date: MONDAY, slot: "abendessen" as const, recipeId: kitchen.dish };
    await saveMeal(home, { ...change, eaters: [kitchen.anna], guests: 3, servingsToCook: 6 });
    expect((await takeOver(home, sent)).toSorted()).toEqual(taken.toSorted());
    expect(await inShort()).toHaveLength(2);
    expect(await storedMeal(taken[0]!)).toMatchObject({ guests: 3, version: 2 });
  });

  test("twice at the same moment", async () => {
    await cook(0);
    await cook(1);
    clock(SUNDAY, "18:00");
    const sent = await whatIsSent();
    const answers: string[][] = [];
    const take = async () => void answers.push((await takeOver(home, sent)).toSorted());
    expect(await together(take, take)).toEqual(["done", "done"]);
    expect(answers).toEqual(Array(2).fill(sent.meals.map(({ id }) => id).toSorted()));
    expect(await inShort()).toHaveLength(2);
  });
});

/** Both wait for the household, and then go on in this order. */
async function together(...works: (() => Promise<unknown>)[]): Promise<unknown[]> {
  const results: Promise<unknown>[] = [];
  await whileLocked(sql`select 1 from household for update`, async (waiting) => {
    for (const [i, work] of works.entries()) {
      results.push(outcome(work()));
      await waiting(i + 1);
    }
  });
  return Promise.all(results);
}

describe("two people at once", () => {
  beforeEach(async () => {
    const dish = await cook(0, { servingsToCook: 4 });
    await rest(dish, 1, { [kitchen.anna]: 2500 });
    clock(SUNDAY, "18:00");
    // Or else some of them would stop once more on the way, to settle it.
    await getWeek(home, BEFORE);
    await newList(home, next(6));
  });

  test("taking over the same week: one of them does, and the other one is told", async () => {
    const [one, other] = [await whatIsSent(), await whatIsSent()];
    const results = await together(() => takeOver(home, one), () => takeOver(home, other));
    expect(results).toEqual(["done", expect.any(ConflictError)]);
    expect((await mealsOf()).map(({ id }) => id).toSorted()).toEqual(one.meals.map(({ id }) => id).toSorted());
    expect(await inShort()).toHaveLength(2);
    await expectRight(home);
  });

  test("both beside something that is planned: only the first one does, as the other has not seen that", async () => {
    await saveMeal(home, { type: "note", date: MONDAY, slot: "abendessen", text: "Fondue", eaters: [] });
    const [earlier, left] = (await getEarlierWeek(home, { monday: MONDAY }))!.meals.map(({ id }) => id) as [string, string];
    // Without the leftover, which would stand in the way of the second one by itself.
    const onlyDish = () => whatIsSent({ also: [earlier], without: [left] });
    const [one, other] = [await onlyDish(), await onlyDish()];
    const results = await together(() => takeOver(home, one), () => takeOver(home, other));
    expect(results).toEqual(["done", expect.any(ConflictError)]);
    expect((await inShort()).filter((meal) => meal.startsWith(MONDAY))).toHaveLength(2);
    // Whoever has looked again can still do it.
    await takeOver(home, await onlyDish());
    expect((await inShort()).filter((meal) => meal.startsWith(MONDAY))).toHaveLength(3);
    await expectRight(home);
  });

  test.each([false, true])("taking over, and planning something in the same place, reversed: %s", async (isReversed) => {
    const sent = await whatIsSent();
    const works = [
      () => takeOver(home, sent),
      () => saveMeal(home, { type: "note", date: MONDAY, slot: "abendessen", text: "Fondue", eaters: [] }),
    ];
    const results = await together(...(isReversed ? works.toReversed() : works));
    // Whoever plans a single meal sees the place and does it on purpose.
    expect(results.filter((result) => result instanceof ConflictError)).toHaveLength(isReversed ? 1 : 0);
    expect(await inShort()).toHaveLength(isReversed ? 1 : 3);
    await expectRight(home);
  });

  test.each([false, true])("taking over, and deleting the dish that it is about, reversed: %s", async (isReversed) => {
    const sent = await whatIsSent();
    const dish = sent.meals[0]!.from;
    const works = [() => takeOver(home, sent), () => deleteMeal(home, dish, { version: 1, withLeftovers: true })];
    const results = await together(...(isReversed ? works.toReversed() : works));
    expect(results.filter((result) => result instanceof ConflictError)).toHaveLength(isReversed ? 1 : 0);
    expect(await inShort()).toHaveLength(isReversed ? 0 : 2);
    await expectRight(home);
  });

  test("taking over, and a new goal: the portions follow it", async () => {
    await setGoal(kitchen.beat, 2000);
    await setGoal(kitchen.anna, 2000);
    const sent = await whatIsSent();
    await db.update(person).set({ userId: null }).where(eq(person.id, kitchen.beat));
    const admin: MemberCtx = { ...home, role: "admin" };
    const results: Promise<unknown>[] = [];
    // The goal is written already, but not there for others yet, when the portions are to be calculated.
    await whileLocked(sql`select 1 from person where id = ${kitchen.beat} for update`, async (waiting) => {
      results.push(outcome(saveGoals(admin, kitchen.beat, goal(3000))));
      await waiting(1);
      results.push(outcome(takeOver(home, sent)));
      await waiting(2);
    });
    expect((await Promise.all(results))[0]).toBe("done");
    expect(await sharesOf(sent.meals[0]!.id)).toEqual({ [kitchen.anna]: 2000, [kitchen.beat]: 3000 });
  });
});

describe("undoing it", () => {
  let taken: string[];
  let dish: string;
  let left: string;
  let alone: string;
  beforeEach(async () => {
    const earlier = await cook(0, { servingsToCook: 4 });
    await rest(earlier, 1, { [kitchen.anna]: 2500 });
    await cook(3);
    clock(SUNDAY, "18:00");
    taken = await takeAll();
    [dish, left, alone] = (await mealsOf()).map(({ id }) => id) as [string, string, string];
  });
  const remaining = async () => (await mealsOf()).map(({ id }) => id);

  test("removes exactly these meals", async () => {
    const own = await saveMeal(home, { type: "note", date: MONDAY, slot: "snack", text: "Kuchen", eaters: [] });
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 3, kept: 0 });
    expect(await remaining()).toEqual([own]);
    expect(await mealsOf(BEFORE)).toHaveLength(3);
    // Again after a lost answer.
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 0, kept: 0 });
  });

  test("keeps what somebody has changed", async () => {
    await saveMeal(home, {
      id: alone, version: 1, type: "recipe", date: next(4), slot: "abendessen", recipeId: kitchen.dish, eaters: [kitchen.anna], guests: 0, servingsToCook: 1,
    });
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 2, kept: 1 });
    expect(await remaining()).toEqual([alone]);
  });

  test("keeps a dish of which somebody has planned or changed a leftover", async () => {
    const more = await saveMeal(home, { type: "leftover", date: next(2), slot: "snack", sourceMealId: dish, shares: { [kitchen.beat]: 1000 } });
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 2, kept: 1 });
    expect(await remaining()).toEqual([dish, more]);
    expect(await versionOf(dish)).toBe(1);
  });

  test("keeps the dish of a changed leftover, too", async () => {
    await saveMeal(home, { id: left, version: 1, type: "leftover", date: next(2), slot: "snack", sourceMealId: dish, shares: { [kitchen.anna]: 2000 } });
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 1, kept: 2 });
    expect(await remaining()).toEqual([dish, left]);
  });

  test("keeps what was cooked, also if only the day has gone by", async () => {
    await mark(home, alone, "cooked");
    clock(next(1), "08:00");
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 1, kept: 2 });
    expect(await remaining()).toEqual([dish, alone]);
  });

  test("does not count new goals as a change", async () => {
    const admin: MemberCtx = { ...home, role: "admin" };
    await saveGoals(admin, kitchen.beat, goal(3000));
    expect(await undoTakeOver(home, taken)).toEqual({ removed: 3, kept: 0 });
  });

  test("reaches nothing of another household", async () => {
    expect(await undoTakeOver(await newHousehold("Clara"), taken)).toEqual({ removed: 0, kept: 0 });
    expect(await remaining()).toHaveLength(3);
  });

  test.each([false, true])("while somebody changes one of them, reversed: %s", async (isReversed) => {
    const works = [
      () => undoTakeOver(home, taken),
      () => saveMeal(home, { id: alone, version: 1, type: "recipe", date: next(4), slot: "abendessen", recipeId: kitchen.dish, eaters: [kitchen.anna], guests: 0, servingsToCook: 1 }),
    ];
    await together(...(isReversed ? works.toReversed() : works));
    expect(await remaining()).toEqual(isReversed ? [alone] : []);
  });
});

test("a week with 150 meals is taken over in one go", async () => {
  await newPerson(home, "Mia");
  const people = (await db.select({ id: person.id }).from(person).orderBy(asc(person.id))).map(({ id }) => id);
  const slots = ["fruehstueck", "mittagessen", "snack", "abendessen"] as const;
  for (let i = 0; i < 150; i++) {
    const place = { date: addDays(BEFORE, i % 7), slot: slots[i % 4]! };
    if (i % 3 === 0) await saveMeal(home, { ...place, type: "food", foodId: kitchen.rice, gramsByPerson: { [people[i % people.length]!]: 50 + i } });
    else await cook(0, { ...place, eaters: people, servingsToCook: people.length });
  }
  clock(SUNDAY, "18:00");
  await getWeek(home, SUNDAY);
  await newList(home, next(6));
  const sent = await whatIsSent();
  expect(sent.meals).toHaveLength(150);
  const start = performance.now();
  const taken = await takeOver(home, sent);
  const took = performance.now() - start;
  expect(took).toBeLessThan(8000);
  expect(await mealsOf()).toHaveLength(150);
  await expectRight(home);
  expect(await undoTakeOver(home, taken)).toEqual({ removed: 150, kept: 0 });
});
