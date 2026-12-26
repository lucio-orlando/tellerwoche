import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { addDays, timeInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createFood, updateFoodPrefs } from "@/server/foods";
import { setMealStatus } from "@/server/meal-status";
import { saveMeal } from "@/server/plan";
import { answerQuickCheck, getQuickCheck } from "@/server/quick-check";
import { getStock, recordChange, setTracking } from "@/server/stock";
import { startDatabase } from "./auth-helpers";
import { expectRight, newList, readList, shown } from "./list-helpers";
import { grams, newDish, newHousehold, plan } from "./plan-helpers";
import { clock, gramsOf, ledgerOf } from "./stock-helpers";

const TODAY = "2026-12-30";
const day = (days: number) => addDays(TODAY, days);
const SUNDAY = day(4);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let anna: string;
let rice: string;
let apples: string;
let milk: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  anna = home.personId;
  rice = await add("Reis", "vorrat");
  apples = await add("Apfel", "gemuese_fruechte");
  milk = await add("Milch", "milch_eier");
  return () => void vi.useRealTimers();
});

const add = (name: string, section: "vorrat" | "gemuese_fruechte" | "milch_eier") =>
  createFood(home, { name, section, per100g: { kcal: 100, protein: 1, fat: 1, carbs: 1 } });
const eat = (foodId: string, amount: number, date = day(1)) =>
  saveMeal(home, { type: "food", date, slot: "abendessen", foodId, gramsByPerson: { [anna]: amount } });
const regular = (foodId: string) => updateFoodPrefs(home, foodId, { regular: true });
const check = (foodId: string, amount: number) => recordChange(home, { reason: "check", foodId, grams: amount });
const say = (foodId: string, state: "have" | "low" | "out") => recordChange(home, { reason: "check", foodId, state });
const asked = async (endDate = SUNDAY) => (await getQuickCheck(home, { endDate })).map(({ name }) => name);

describe("a food without an amount that a meal has used since somebody looked", () => {
  const herbs = () => createFood(home, { name: "Oregano", section: "gewuerze_oel", per100g: { kcal: 100, protein: 1, fat: 1, carbs: 1 } });
  /** Said to be there on day 0, used the same evening, and needed again on day 3. */
  async function usedAndNeeded(foodId: string) {
    clock(TODAY, "08:00");
    await setTracking(home, foodId, "simple");
    await say(foodId, "have");
    await eat(foodId, 50, day(0));
    await eat(foodId, 50, day(3));
  }

  test("is asked about before the next list, and is on it without an answer", async () => {
    await usedAndNeeded(rice);
    expect(await asked()).toEqual([]);
    // On the same evening, before the meal is settled, and on the days after.
    for (const [days, time] of [[0, "23:00"], [1, "12:00"]] as const) {
      clock(day(days), time);
      expect(await asked(), `day ${days}`).toEqual(["Reis"]);
    }
    await newList(home, SUNDAY);
    expect((await shown(home)).items).toMatchObject([{ text: "Reis", atHome: { state: "have", doubtful: true, isUsed: true } }]);
    await expectRight(home);
    await answerQuickCheck(home, rice, { kind: "enough", grams: null });
    expect(await readList(home)).toEqual([]);
  });

  test("stays off a list that somebody has looked or shopped for, however often it is cooked", async () => {
    await newList(home, SUNDAY);
    await usedAndNeeded(milk);
    clock(day(1), "12:00");
    expect(await readList(home)).toEqual([]);
    await expectRight(home);
  });

  test("is left alone if the meal was skipped or needs none of it, and if it lasts for many meals", async () => {
    const oregano = await herbs();
    await usedAndNeeded(oregano);
    await setTracking(home, milk, "simple");
    await say(milk, "have");
    const skipped = await eat(milk, 50, day(0));
    await eat(milk, 50, day(3));
    await setMealStatus(home, skipped, "skipped", { version: 1, removeLeftovers: false });
    clock(day(1), "12:00");
    expect(await asked()).toEqual([]);
  });

  test("in another household, says nothing here", async () => {
    const [millet] = await db.insert(food).values({ sourceId: 1, name: "Hirse", section: "vorrat", tracking: "simple", kcal: 1, protein: 1, fat: 1, carbs: 1 }).returning();
    try {
      await say(millet!.id, "have");
      await saveMeal(neighbours, { type: "food", date: day(0), slot: "abendessen", foodId: millet!.id, gramsByPerson: { [neighbours.personId]: 50 } });
      await eat(millet!.id, 50, day(3));
      clock(day(1), "12:00");
      // Which settles their meal.
      await getStock(neighbours);
      expect(await asked()).toEqual([]);
    } finally {
      await db.delete(household);
      await db.delete(food).where(eq(food.id, millet!.id));
    }
  });
});

describe("the quick check asks about", () => {
  test("nothing, if nothing is planned and nothing regular", async () => {
    await check(rice, 100);
    clock(day(60), "12:00");
    expect(await getQuickCheck(home, { endDate: day(64) })).toEqual([]);
  });

  test("each planned food in doubt once, with what it is for and what is known", async () => {
    const dish = await newDish(home, [grams(200, rice), grams(5, milk)], { servings: 1, title: "Milchreis" });
    await plan(home, { date: day(1), recipeId: dish, eaters: [anna] });
    await plan(home, { date: day(2), recipeId: dish, eaters: [anna] });
    const meals = [1, 2].map((days) => ({ id: expect.any(String), date: day(days), slot: "abendessen", title: "Milchreis" }));
    expect(await getQuickCheck(home, { endDate: SUNDAY })).toEqual([
      { foodId: milk, name: "Milch", tracking: "simple", needed: 10, enough: null, portions: [], known: null, meals },
      { foodId: rice, name: "Reis", tracking: "amount", needed: 400, enough: 400, portions: [], known: null, meals },
    ]);
    await check(rice, 300);
    await say(milk, "have");
    expect(await asked()).toEqual([]);
    clock(day(1), "12:00");
    expect(await asked()).toEqual([]);
    // Dairy is in doubt after five days, and rice after two weeks.
    clock(day(15), "12:00");
    await plan(home, { date: day(16), recipeId: dish, eaters: [anna] });
    expect(await getQuickCheck(home, { endDate: day(18) })).toMatchObject([
      { name: "Milch", known: { state: "have" }, meals: [{ title: "Milchreis" }] },
      { name: "Reis", needed: 200, known: null, meals: [{ title: "Milchreis" }] },
    ]);
  });

  test("what a planned food had left, as long as something was", async () => {
    await check(apples, 700);
    await eat(apples, 200, day(7));
    clock(day(6), "12:00");
    expect(await getQuickCheck(home, { endDate: day(8) })).toMatchObject([{ name: "Apfel", needed: 200, enough: 200, known: { grams: 700, state: null } }]);
  });

  test("only what is needed until the last day", async () => {
    await eat(rice, 100, day(6));
    expect(await asked(day(5))).toEqual([]);
    expect(await asked(day(6))).toEqual(["Reis"]);
  });

  test("regular foods, in doubt or not, unless they are known to be gone", async () => {
    for (const food of [rice, apples, milk]) await regular(food);
    expect(await asked()).toEqual(["Apfel", "Milch", "Reis"]);
    await check(rice, 0);
    await check(apples, 500);
    await say(milk, "low");
    clock(day(1), "12:00");
    expect(await asked()).toEqual(["Apfel", "Milch"]);
    await say(milk, "out");
    clock(day(2), "12:00");
    expect(await asked()).toEqual(["Apfel"]);
    expect(await getQuickCheck(home, { endDate: SUNDAY })).toMatchObject([{ needed: null, enough: 500, known: { grams: 500 }, meals: [] }]);
  });

  test("no regular food that somebody has looked at or bought today", async () => {
    await regular(apples);
    await check(apples, 500);
    expect(await asked()).toEqual([]);
    clock(day(1), "10:00");
    expect(await asked()).toEqual(["Apfel"]);
    await recordChange(home, { reason: "bought", foodId: apples, grams: 1000 });
    expect(await asked()).toEqual([]);
  });

  test("a food again of which more was used than there was, however short ago somebody looked", async () => {
    await check(rice, 100);
    await eat(rice, 300, TODAY);
    await eat(rice, 200, day(1));
    clock(TODAY, "21:01");
    expect(await asked()).toEqual(["Reis"]);
  });

  test("at most 15 foods in doubt that a meal needs, and the others are on the list", async () => {
    const vegetables = await Promise.all(Array.from({ length: 16 }, (_, i) => add(`Gemüse ${10 + i}`, "gemuese_fruechte")));
    await plan(home, { date: day(1), recipeId: await newDish(home, vegetables.map((id) => grams(100, id)), { servings: 1 }), eaters: [anna] });
    const names = await asked();
    expect(names).toEqual(Array.from({ length: 15 }, (_, i) => `Gemüse ${10 + i}`));
    for (const id of vegetables.slice(0, 15)) await answerQuickCheck(home, id, { kind: "enough", grams: 100 });
    await newList(home, SUNDAY);
    expect(await readList(home)).toEqual(["Gemüse 25 100"]);
  });

  test("first of all what may still be there, as an answer saves buying it again", async () => {
    const vegetables = await Promise.all(Array.from({ length: 16 }, (_, i) => add(`Gemüse ${10 + i}`, "gemuese_fruechte")));
    // Seen long ago: a vegetable is hardly there any more, and rice may well be. Nobody has ever seen the others.
    await check(vegetables[15]!, 300);
    await check(rice, 500);
    await say(milk, "have");
    clock(day(20), "12:00");
    const dish = await newDish(home, [...vegetables, rice, milk].map((id) => grams(100, id)), { servings: 1 });
    await plan(home, { date: day(21), recipeId: dish, eaters: [anna] });
    const names = await asked(day(23));
    expect(names).toHaveLength(15);
    expect(names.slice(-4)).toEqual(["Gemüse 21", "Gemüse 25", "Milch", "Reis"]);
  });

  test("dairy before vegetables, and last of all what is bought every week anyway", async () => {
    const add10 = (name: string, section: "gemuese_fruechte" | "milch_eier") => Promise.all(Array.from({ length: 10 }, (_, i) => add(`${name} ${10 + i}`, section)));
    const [weekly, vegetables, dairy] = [await add10("Apfel", "gemuese_fruechte"), await add10("Gemüse", "gemuese_fruechte"), await add10("Käse", "milch_eier")];
    for (const id of weekly) await regular(id);
    for (const id of [...weekly, ...vegetables]) await check(id, 300);
    for (const id of dairy) await say(id, "have");
    clock(day(20), "12:00");
    const ask = async (foods: string[], date: string) => {
      const dish = await newDish(home, foods.map((id) => grams(100, id)), { servings: 1 });
      await plan(home, { date, recipeId: dish, eaters: [anna] });
      const names = await asked(date);
      const count = (name: string) => names.filter((one) => one.startsWith(name)).length;
      return [count("Käse"), count("Gemüse"), names.length];
    };
    expect(await ask([...weekly, ...vegetables], day(21))).toEqual([0, 10, 15]);
    expect(await ask(dairy, day(22))).toEqual([10, 5, 15]);
  });

  test("every regular food beside those, as nothing would put it on the list if nobody was asked", async () => {
    const vegetables = await Promise.all(Array.from({ length: 16 }, (_, i) => add(`Gemüse ${10 + i}`, "gemuese_fruechte")));
    await plan(home, { date: day(1), recipeId: await newDish(home, vegetables.map((id) => grams(100, id)), { servings: 1 }), eaters: [anna] });
    for (const food of [rice, milk]) await regular(food);
    await say(milk, "have");
    // Sure to be there, and the plan needs it.
    await check(rice, 500);
    await eat(rice, 200);
    clock(day(1), "12:00");
    const names = await asked();
    // The rice takes the place of a vegetable that is on the list without an answer, and the milk nobody's.
    expect(names).toEqual([...Array.from({ length: 14 }, (_, i) => `Gemüse ${10 + i}`), "Reis", "Milch"]);
    await newList(home, SUNDAY);
    expect((await readList(home)).slice(-2)).toEqual(["Gemüse 24 100", "Gemüse 25 100"]);
  });

  test("nothing of the neighbours, and refuses a day that no list can end on", async () => {
    await eat(rice, 200);
    expect(await getQuickCheck(neighbours, { endDate: SUNDAY })).toEqual([]);
    await expect(getQuickCheck(home, { endDate: day(-1) })).rejects.toThrow(ZodError);
    await expect(getQuickCheck(home, { endDate: day(57) })).rejects.toThrow(ZodError);
  });
});

describe("an answer", () => {
  test("is not asked for again, and the list goes by it", async () => {
    await eat(rice, 300);
    await regular(apples);
    await regular(milk);
    await answerQuickCheck(home, rice, { kind: "enough", grams: 300 });
    await answerQuickCheck(home, apples, { kind: "none" });
    await answerQuickCheck(home, milk, { kind: "enough", grams: null });
    expect(await asked()).toEqual([]);
    await newList(home, SUNDAY);
    expect(await readList(home)).toEqual(["Apfel 500"]);
  });

  test("of enough means what was asked for, and never less than what is known", async () => {
    await answerQuickCheck(home, rice, { kind: "enough", grams: 300 });
    expect(await gramsOf(home, rice)).toBe(300);
    await answerQuickCheck(home, rice, { kind: "enough", grams: 200 });
    expect(await gramsOf(home, rice)).toBe(300);
    clock(day(20), "12:00");
    await answerQuickCheck(home, rice, { kind: "enough", grams: 200 });
    expect(await gramsOf(home, rice)).toBe(200);
  });

  test("of some is an amount, or little of a simply tracked food", async () => {
    await eat(rice, 300);
    await regular(milk);
    await answerQuickCheck(home, rice, { kind: "some", grams: 120 });
    await answerQuickCheck(home, milk, { kind: "some" });
    await newList(home, SUNDAY);
    expect(await readList(home)).toEqual(["Milch", "Reis 180"]);
  });

  test("of none leaves nothing, and can be changed right away", async () => {
    await eat(rice, 300);
    await eat(milk, 10);
    for (const food of [rice, milk]) await answerQuickCheck(home, food, { kind: "none" });
    await newList(home, SUNDAY);
    expect(await readList(home)).toEqual(["Milch", "Reis 300"]);
    await answerQuickCheck(home, rice, { kind: "enough", grams: 300 });
    await answerQuickCheck(home, milk, { kind: "enough", grams: null });
    expect(await readList(home)).toEqual([]);
  });

  test("that does not fit how the food is tracked changes nothing", async () => {
    await setTracking(home, rice, "simple");
    await expect(answerQuickCheck(home, milk, { kind: "enough", grams: 300 })).rejects.toThrow(ConflictError);
    await expect(answerQuickCheck(home, apples, { kind: "enough", grams: null })).rejects.toThrow(ConflictError);
    await expect(answerQuickCheck(home, apples, { kind: "some" })).rejects.toThrow(ConflictError);
    await expect(answerQuickCheck(home, apples, { kind: "some", grams: -1 })).rejects.toThrow(ZodError);
    await expect(answerQuickCheck(home, "x", { kind: "none" })).rejects.toThrow(ZodError);
    await expect(answerQuickCheck(neighbours, apples, { kind: "none" })).rejects.toThrow(NotFoundError);
    expect((await ledgerOf(home)).filter(({ foodId }) => foodId !== rice)).toEqual([]);
  });
});
