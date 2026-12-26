import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { factsOf, inputOf, isSamePlan, type Plan, planOf, type RecipePlan } from "@/app/(app)/plan/draft";
import { cook, divideByHand, invite, movePortion, type Table, toggleEater } from "@/app/(app)/plan/table";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { mealShare } from "@/db/schema/plan";
import { addDays } from "@/domain/dates";
import { decimalNumber } from "@/forms/typed-number";
import { correctMeal } from "@/server/correct-meal";
import { isSameMeal } from "@/server/dishes";
import { findMeal } from "@/server/meal-choices";
import { type MealInput, mealInput } from "@/server/meal-input";
import { getWeek, saveMeal } from "@/server/plan";
import { startDatabase } from "./auth-helpers";
import { grams, mark, newDish, newPerson } from "./plan-helpers";
import { clock, newKitchen, storedMeal } from "./stock-helpers";

// Before it saves, the sheet says what a correction does. It decides that itself, and the server once more. These
// cases go through both.

const TODAY = "2026-12-30";
const day = (days: number) => addDays(TODAY, days);

let database: Awaited<ReturnType<typeof startDatabase>>;
let kitchen: Awaited<ReturnType<typeof newKitchen>>;
let mia: string;
let other: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(TODAY, "12:00");
  await db.delete(household);
  kitchen = await newKitchen();
  mia = await newPerson(kitchen.home, "Mia");
  other = await newDish(kitchen.home, [grams(100, kitchen.rice)]);
  return () => void vi.useRealTimers();
});

const dinner = (): MealInput => ({
  type: "recipe", date: day(-1), slot: "abendessen", recipeId: kitchen.dish, servingsToCook: 4, eaters: [kitchen.anna, kitchen.beat], guests: 0,
});
const seen = async (id: string) => (await findMeal(kitchen.home, id))!;
/** As `saveMealAction` reads it. */
const sent = (plan: Plan, date: string, id: string, version: number) => {
  const input = inputOf(plan, { date, slot: "abendessen" }, { id, version });
  const typed = Object.entries(input.type === "food" ? input.gramsByPerson : {});
  return { ...input, gramsByPerson: Object.fromEntries(typed.map(([person, amount]) => [person, decimalNumber(amount)])) } as MealInput & { id: string; version: number };
};

/** What the sheet thinks of this change, and what the server does. */
async function isSameForBoth(meal: MealInput, change: (plan: Plan) => Plan) {
  const id = await saveMeal(kitchen.home, meal);
  const before = planOf(await seen(id));
  const after = change(before);
  const eaters = await db.select().from(mealShare).where(eq(mealShare.mealId, id));
  return [isSamePlan(after, before), isSameMeal({ ...(await storedMeal(id))!, eaters }, mealInput.parse(sent(after, TODAY, id, 1)))];
}

describe("is it only moved?", () => {
  const atTable = (change: (table: Table) => Table) => (plan: Plan) => ({ ...plan, table: change((plan as RecipePlan).table) }) as Plan;
  const goals = () => ({ [kitchen.anna]: null, [kitchen.beat]: null });
  test.each([
    ["nothing changes", true, atTable((table) => table)],
    ["somebody leaves and sits down again", true, atTable((table) => toggleEater(toggleEater(table, kitchen.anna), kitchen.anna))],
    ["somebody leaves", false, atTable((table) => toggleEater(table, kitchen.anna))],
    ["somebody else comes instead", false, atTable((table) => toggleEater(toggleEater(table, kitchen.anna), mia))],
    ["a guest comes", false, atTable((table) => invite(table, 1))],
    ["more is cooked", false, atTable((table) => cook(table, 5))],
    ["the same split is by hand from now on", false, atTable(divideByHand)],
    ["somebody gets more", false, atTable((table) => movePortion(table, kitchen.anna, 1, goals()))],
    ["it is another recipe", false, (plan) => ({ ...plan, recipe: { ...(plan as RecipePlan).recipe, id: other } }) as Plan],
  ] satisfies [string, boolean, (plan: Plan) => Plan][])("a dish: %s", async (_, isSame, change) => {
    expect(await isSameForBoth(dinner(), change)).toEqual([isSame, isSame]);
  });

  test("a dish that is divided by hand", async () => {
    const shares = { [kitchen.anna]: 4000, [kitchen.beat]: 2000 };
    const byHand = { ...dinner(), manualShares: { shares, guestShare: 0, leftoverShare: 4000 } } as MealInput;
    expect(await isSameForBoth(byHand, (plan) => plan)).toEqual([true, true]);
    expect(await isSameForBoth(byHand, atTable((table) => movePortion(table, kitchen.beat, 1, goals())))).toEqual([false, false]);
    expect(await isSameForBoth(byHand, atTable((table) => ({ ...table, byHand: null })))).toEqual([false, false]);
  });

  test("a leftover", async () => {
    const sourceMealId = await saveMeal(kitchen.home, dinner());
    const rest: MealInput = { type: "leftover", date: TODAY, slot: "mittagessen", sourceMealId, shares: { [kitchen.anna]: 500, [kitchen.beat]: 500 } };
    const withShares = (shares: Record<string, number>) => (plan: Plan) =>
      plan.type === "leftover" ? { ...plan, split: { ...plan.split, shares } } : plan;
    // In another order, too.
    expect(await isSameForBoth(rest, withShares({ [kitchen.beat]: 500, [kitchen.anna]: 500 }))).toEqual([true, true]);
    expect(await isSameForBoth(rest, withShares({ [kitchen.anna]: 500, [kitchen.beat]: 600 }))).toEqual([false, false]);
    expect(await isSameForBoth(rest, withShares({ [kitchen.anna]: 500 }))).toEqual([false, false]);
    expect(await isSameForBoth(rest, withShares({ [kitchen.anna]: 500, [kitchen.beat]: 500, [mia]: 500 }))).toEqual([false, false]);
  });

  test("a single food", async () => {
    const snack: MealInput = { type: "food", date: TODAY, slot: "snack", foodId: kitchen.rice, gramsByPerson: { [kitchen.anna]: 50, [kitchen.beat]: 80 } };
    const withGrams = (amounts: Record<string, string>) => (plan: Plan) => ({ ...plan, grams: amounts }) as Plan;
    // However it is written.
    for (const typed of ["50.0", "050", "50 ", "50,00"]) {
      expect(await isSameForBoth(snack, withGrams({ [kitchen.anna]: typed, [kitchen.beat]: "80" })), typed).toEqual([true, true]);
    }
    const half: MealInput = { ...snack, gramsByPerson: { [kitchen.anna]: 80.5 } };
    expect(await isSameForBoth(half, withGrams({ [kitchen.anna]: "80,5" }))).toEqual([true, true]);
    expect(await isSameForBoth(half, withGrams({ [kitchen.anna]: "80,6" }))).toEqual([false, false]);
    expect(await isSameForBoth(snack, withGrams({ [kitchen.beat]: "80", [kitchen.anna]: "50" }))).toEqual([true, true]);
    expect(await isSameForBoth(snack, withGrams({ [kitchen.anna]: "50", [kitchen.beat]: "90" }))).toEqual([false, false]);
    expect(await isSameForBoth(snack, withGrams({ [kitchen.anna]: "50" }))).toEqual([false, false]);
    expect(await isSameForBoth(snack, (plan) => (plan.type === "food" ? { ...plan, food: { ...plan.food, id: kitchen.chicken } } : plan))).toEqual([false, false]);
  });

  test("a note, with spaces that are not kept", async () => {
    const note: MealInput = { type: "note", date: TODAY, slot: "snack", text: "Fondue bei Oma", eaters: [kitchen.anna] };
    const withText = (text: string) => (plan: Plan) => ({ ...plan, text }) as Plan;
    for (const text of ["Fondue bei Oma ", "  Fondue  bei Oma"]) expect(await isSameForBoth(note, withText(text)), text).toEqual([true, true]);
  });
});

test.each([
  // From, to, and whether a meal that was cooked is still cooked then.
  [-2, -2, true],
  [-2, -1, true],
  [-1, -2, true],
  [-1, 0, false],
  [-1, 1, false],
  [0, -1, true],
  [0, 0, true],
  [0, 1, false],
  [1, 0, true],
  [1, 1, true],
  [1, 2, false],
  [2, 1, true],
])("does it stay cooked? from day %i to day %i", async (from, to, staysCooked) => {
  const id = await saveMeal(kitchen.home, { ...dinner(), date: day(from) });
  if (from >= 0) await mark(kitchen.home, id, "cooked");
  else await getWeek(kitchen.home, TODAY);
  for (const guests of [0, 1]) {
    const meal = await seen(id);
    expect(meal).toMatchObject({ status: "cooked", date: day(from) });
    const facts = factsOf(planOf(meal), meal, day(to), TODAY);
    expect(facts).toMatchObject({ staysCooked, isPlannedAgain: !staysCooked });
    const plan = facts.plan as RecipePlan;
    // Only moved, or with a guest as well.
    await correctMeal(kitchen.home, sent({ ...plan, table: invite(plan.table, guests) }, day(to), id, meal.version));
    expect(await storedMeal(id)).toMatchObject({ status: staysCooked ? "cooked" : "planned", date: day(to) });
    // Back to where it was, for the second time.
    await correctMeal(kitchen.home, sent(planOf(await seen(id)), day(from), id, (await seen(id)).version));
    if (from >= 0 && (await seen(id)).status !== "cooked") await mark(kitchen.home, id, "cooked");
  }
});
