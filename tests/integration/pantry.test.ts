import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { addDays, timeInZurich } from "@/domain/dates";
import type { StockState } from "@/domain/stock";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createFood, savePortion, updateFoodPrefs } from "@/server/foods";
import { checkAmount, checkState, getPantry, getPantryFood, searchPantry, undoChange } from "@/server/pantry";
import { deleteMeal, MealSettledError, saveMeal } from "@/server/plan";
import { recordChange, setTracking } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";
import { addItem, itemsOn, newList, readList, setItem, shown } from "./list-helpers";
import { grams, mark, newDish, newHousehold, outcome, plan } from "./plan-helpers";
import { clock, gramsOf } from "./stock-helpers";

const TODAY = "2026-12-30";

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let rice: string;
let milk: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g });
  milk = await createFood(home, { name: "Milch", section: "milch_eier", per100g });
  return () => void vi.useRealTimers();
});

const check = (amount: number) => recordChange(home, { reason: "check", foodId: rice, grams: amount });
const buy = (amount: number) => recordChange(home, { reason: "bought", foodId: rice, grams: amount });
const cook = async (amount: number, time = "13:00") => {
  const id = await plan(home, { date: TODAY, recipeId: await newDish(home, [grams(amount, rice)]), eaters: [home.personId], servingsToCook: 2 });
  clock(TODAY, time);
  await mark(home, id, "cooked");
  return id;
};
const riceNow = () => getPantryFood(home, rice);
/** The last changes in short, the newest first: "bought 300: possible". */
const history = async () => (await riceNow()).changes.map(({ reason, grams, undo }) => `${reason} ${grams}: ${undo}`);

describe("the pantry", () => {
  test("holds what anything is known about, and regular foods", async () => {
    expect(await getPantry(home)).toEqual([]);
    await check(500);
    expect((await getPantry(home)).map(({ name }) => name)).toEqual(["Reis"]);
    await updateFoodPrefs(home, milk, { regular: true });
    const byName = Object.fromEntries((await getPantry(home)).map((item) => [item.name, item]));
    expect(byName).toEqual({
      Reis: {
        id: rice, name: "Reis", section: "vorrat", tracking: "amount", regular: false, fullName: null, gramsPerPiece: null, isCounted: false, grams: 500, state: null,
        isDoubtful: false, isEstimate: false, confirmedAt: timeInZurich(TODAY, "12:00").toISOString(),
      },
      Milch: {
        id: milk, name: "Milch", section: "milch_eier", tracking: "simple", regular: true, fullName: null, gramsPerPiece: null, isCounted: false, grams: 0, state: null,
        isDoubtful: true, isEstimate: true, confirmedAt: null,
      },
    });
    expect(await getPantry(neighbours)).toEqual([]);
  });

  test("an amount is an estimate unless somebody has looked since food last came or went", async () => {
    const isEstimate = async () => (await riceNow()).isEstimate;
    await buy(500);
    expect(await isEstimate()).toBe(true);
    await check(400);
    expect(await isEstimate()).toBe(false);
    await cook(100);
    expect(await isEstimate()).toBe(true);
    await check(300);
    expect(await isEstimate()).toBe(false);
    clock(addDays(TODAY, 30), "12:00");
    expect(await riceNow()).toMatchObject({ isEstimate: true, isDoubtful: true, grams: 300 });
  });

  test("knows what a piece weighs in this household", async () => {
    await savePortion(home, rice, "stueck", 80);
    expect((await riceNow()).gramsPerPiece).toBe(80);
  });
});

describe("the search", () => {
  test("finds every food, with its stock if there is any", async () => {
    await check(500);
    expect(await searchPantry(home, "reis")).toMatchObject([{ id: rice, grams: 500, isDoubtful: false }]);
    expect(await searchPantry(home, "milch")).toMatchObject([{ id: milk, state: null, isDoubtful: true, confirmedAt: null }]);
    expect(await searchPantry(home, "  ")).toEqual([]);
    expect(await searchPantry(neighbours, "reis")).toEqual([]);
  });
});

describe("the last changes of a food", () => {
  test("say what can be taken back", async () => {
    await check(500);
    clock(TODAY, "12:30");
    await buy(300);
    await cook(200);
    expect(await history()).toEqual(["cooked -200: cooked", "bought 300: possible", "check 500: possible"]);
    expect((await riceNow()).changes[0]).toMatchObject({ meal: { title: "Reispfanne", date: TODAY, slot: "abendessen" }, mode: "delta" });
  });

  test("what somebody has looked at since makes no difference any more", async () => {
    await buy(300);
    await cook(100);
    clock(TODAY, "13:30");
    await check(500);
    expect(await history()).toEqual(["check 500: possible", "cooked -100: overtaken", "bought 300: overtaken"]);
  });

  test("a meal that is deleted, and one that is over but not settled", async () => {
    await check(900);
    const id = await cook(200);
    await deleteMeal(home, id, { version: 2, withLeftovers: false });
    await saveMeal(home, { type: "food", date: TODAY, slot: "abendessen", foodId: rice, gramsByPerson: { [home.personId]: 100 } });
    clock(TODAY, "21:30");
    const { changes, grams: left } = await riceNow();
    expect(left).toBe(600);
    expect(changes).toMatchObject([
      { id: null, grams: -100, undo: "cooked", meal: { slot: "abendessen", date: TODAY } },
      { grams: -200, undo: "mealDeleted", meal: null },
      { grams: 900, undo: "possible" },
    ]);
  });

  test("switching the tracking cannot be taken back, and neither can anything from before", async () => {
    await check(500);
    clock(TODAY, "12:10");
    await check(400);
    await setTracking(home, rice, "simple");
    const first = await riceNow();
    // The switch has carried over that there is some, which looks like a check.
    expect(first).toMatchObject({ state: "have", changes: [{ state: "have", undo: "switched" }, { undo: "beforeSwitch" }, { undo: "beforeSwitch" }] });
    for (const { id } of first.changes) await expect(undoChange(home, id!)).rejects.toThrow(ConflictError);
    clock(TODAY, "12:20");
    await recordChange(home, { reason: "check", foodId: rice, state: "low" });
    clock(TODAY, "12:30");
    await setTracking(home, rice, "amount");
    await buy(300);
    const undos = (await riceNow()).changes.map(({ undo }) => undo);
    expect(undos).toEqual(["possible", "switched", "beforeSwitch", "switched", "beforeSwitch", "beforeSwitch"]);
  });

  test("a switch is one even if everything before it is taken back", async () => {
    await cookTomorrow(300);
    const listId = await newList(home, addDays(TODAY, 3));
    const itemId = (await itemsOn(listId))[0]!.id;
    await setItem(home, itemId, "bought");
    clock(TODAY, "12:10");
    await setTracking(home, rice, "simple");
    expect((await riceNow()).changes.map(({ undo }) => undo)).toEqual(["switched", "beforeSwitch"]);
    // On the list, it still can be.
    await setItem(home, itemId, "needed");
    expect((await riceNow()).changes.map(({ undo }) => undo)).toEqual(["switched"]);
  });

  test("a purchase from a closed list stays, whether somebody has looked since or not", async () => {
    await cookTomorrow(300);
    const listId = await newList(home, addDays(TODAY, 3));
    await setItem(home, (await itemsOn(listId))[0]!.id, "bought");
    await newList(home, addDays(TODAY, 4));
    const bought = async () => (await riceNow()).changes.find(({ reason }) => reason === "bought")!;
    expect((await bought()).undo).toBe("closedList");
    await expect(undoChange(home, (await bought()).id!)).rejects.toThrow(ConflictError);
    clock(TODAY, "12:30");
    await check(100);
    expect((await bought()).undo).toBe("overtaken");
    await expect(undoChange(home, (await bought()).id!)).rejects.toThrow(ConflictError);
    expect(await gramsOf(home, rice)).toBe(100);
    expect(await itemsOn(listId)).toMatchObject([{ state: "bought", grams: 300 }]);
  });

  test("are at most ten, without those taken back", async () => {
    for (let i = 1; i <= 12; i++) await check(i * 100);
    await undoChange(home, (await riceNow()).changes[0]!.id!);
    expect((await riceNow()).changes.map((change) => change.grams)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((i) => i * 100));
  });
});

describe("taking back", () => {
  test("brings back what was true before", async () => {
    await check(500);
    clock(TODAY, "12:30");
    await undoChange(home, await check(50));
    expect(await riceNow()).toMatchObject({ grams: 500 });
  });

  test("what a meal has used is refused as before", async () => {
    await check(500);
    await cook(200);
    await expect(undoChange(home, (await riceNow()).changes[0]!.id!)).rejects.toThrow(MealSettledError);
  });

  test("a second time says that somebody was faster", async () => {
    const id = await check(500);
    await undoChange(home, id);
    await expect(undoChange(home, id)).rejects.toThrow(ConflictError);
  });

  test("something bought opens it on the list again, even after somebody has looked", async () => {
    await cookTomorrow(300);
    const listId = await newList(home, addDays(TODAY, 3));
    await setItem(home, (await itemsOn(listId))[0]!.id, "bought");
    expect(await readList(home)).toEqual(["Reis 300 bought"]);
    clock(TODAY, "12:30");
    await check(100);
    const bought = (await riceNow()).changes.find(({ reason }) => reason === "bought")!;
    expect(bought.undo).toBe("possible");
    await undoChange(home, bought.id!);
    expect(await gramsOf(home, rice)).toBe(100);
    expect(await readList(home)).toEqual(["Reis 200"]);
  });
});

const cookTomorrow = async (amount: number) =>
  plan(home, { date: addDays(TODAY, 1), recipeId: await newDish(home, [grams(amount, rice)]), eaters: [home.personId], servingsToCook: 2 });

describe("saying how much is there", () => {
  const seenNow = async () => (await getPantryFood(home, rice)).confirmedAt;
  /** As somebody who has the stock of this moment in front of them. */
  const say = async (amount: number, seen: number) => checkAmount(home, { foodId: rice, grams: amount, seen, seenAt: await seenNow() });

  test("counts from then on, also for the list", async () => {
    await cookTomorrow(300);
    await newList(home, addDays(TODAY, 3));
    await addItem(home, (await shown(home)).id, "Kerzen");
    await say(100, 0);
    expect(await gramsOf(home, rice)).toBe(100);
    expect(await readList(home)).toEqual(["Reis 200", "Kerzen"]);
    await say(0, 100);
    expect(await gramsOf(home, rice)).toBe(0);
  });

  test("is refused if the amount is not the one that the person has seen", async () => {
    await check(500);
    await cook(300);
    await expect(say(500, 500)).rejects.toThrow(ConflictError);
    expect(await gramsOf(home, rice)).toBe(200);
    await say(500, 200);
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("goes through again if the answer to the first time was lost", async () => {
    await check(500);
    const said = { foodId: rice, grams: 300, seen: 500, seenAt: await seenNow() };
    clock(TODAY, "12:30");
    await checkAmount(home, said);
    await checkAmount(home, said);
    expect(await gramsOf(home, rice)).toBe(300);
  });

  test("is refused if somebody has looked since, also if the amount is the same again", async () => {
    await check(500);
    const seenAt = await seenNow();
    clock(TODAY, "12:30");
    await check(200);
    await check(500);
    // A request that was held up on its way.
    await expect(checkAmount(home, { foodId: rice, grams: 300, seen: 500, seenAt })).rejects.toThrow(ConflictError);
    expect(await gramsOf(home, rice)).toBe(500);
  });

  test("of two people at once, the second learns of the first", async () => {
    await check(500);
    const seenAt = await seenNow();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from household where id = ${home.householdId} for update`, async (waiting) => {
      results = [100, 200].map((amount) => outcome(checkAmount(home, { foodId: rice, grams: amount, seen: 500, seenAt })));
      await waiting(2);
    });
    const ends = await Promise.all(results);
    expect(ends.filter((end) => end === "done")).toHaveLength(1);
    expect(ends).toContainEqual(expect.any(ConflictError));
  });

  test("needs an amount, and a food that is tracked by amount", async () => {
    for (const amount of [-1, Number.NaN, Infinity]) {
      await expect(checkAmount(home, { foodId: rice, grams: amount, seen: 0, seenAt: null })).rejects.toThrow(ZodError);
    }
    await expect(checkAmount(home, { foodId: milk, grams: 100, seen: 0, seenAt: null })).rejects.toThrow(ConflictError);
  });
});

describe("saying whether something is there", () => {
  const seenNow = async () => (await getPantryFood(home, milk)).confirmedAt;
  /** A minute later, as each change is told by its time. */
  const say = async (state: StockState, seenAt: string | null) => {
    vi.setSystemTime(Date.now() + 60_000);
    await checkState(home, { foodId: milk, state, seenAt });
  };
  const stored = async () => {
    const { state, changes } = await getPantryFood(home, milk);
    return { state, count: changes.length };
  };

  test("counts if nothing has changed since the person looked", async () => {
    await say("low", null);
    await say("out", await seenNow());
    expect(await stored()).toEqual({ state: "out", count: 2 });
  });

  test("is refused if it arrives after a newer one, also if that has only confirmed what was there", async () => {
    await say("low", null);
    const seenAt = await seenNow();
    await say("low", seenAt);
    await expect(say("out", seenAt)).rejects.toThrow(ConflictError);
    await say("have", await seenNow());
    await expect(say("out", seenAt)).rejects.toThrow(ConflictError);
    expect(await stored()).toEqual({ state: "have", count: 3 });
  });

  test("is done if that is what counts anyway, and is not written twice", async () => {
    await say("low", null);
    const seenAt = await seenNow();
    await say("out", seenAt);
    await say("out", seenAt);
    expect(await stored()).toEqual({ state: "out", count: 2 });
  });

  test("needs a food that is not tracked by amount, and is one of the household", async () => {
    await expect(checkState(home, { foodId: rice, state: "out", seenAt: null })).rejects.toThrow(ConflictError);
    await expect(checkState(neighbours, { foodId: milk, state: "out", seenAt: null })).rejects.toThrow(NotFoundError);
    await expect(checkState(home, { foodId: milk, state: "out", seenAt: "today" })).rejects.toThrow(ZodError);
  });
});

test("foods and changes of another household do not exist", async () => {
  const id = await check(500);
  await expect(getPantryFood(neighbours, rice)).rejects.toThrow(NotFoundError);
  await expect(checkAmount(neighbours, { foodId: rice, grams: 5, seen: 0, seenAt: null })).rejects.toThrow(NotFoundError);
  await expect(undoChange(neighbours, id)).rejects.toThrow(NotFoundError);
  await expect(undoChange(home, crypto.randomUUID())).rejects.toThrow(NotFoundError);
  expect(await gramsOf(home, rice)).toBe(500);
});

test("of a shared food, each household sees only its own changes", async () => {
  const values = { sourceId: 7, name: "Hirse", section: "vorrat", tracking: "amount", kcal: 1, protein: 1, fat: 1, carbs: 1 } as const;
  const [millet] = await db.insert(food).values(values).returning();
  try {
    await recordChange(neighbours, { reason: "check", foodId: millet!.id, grams: 700 });
    expect(await getPantryFood(home, millet!.id)).toMatchObject({ grams: 0, isDoubtful: true, changes: [] });
    expect(await getPantry(home)).toEqual([]);
  } finally {
    await db.delete(household);
    await db.delete(food).where(eq(food.id, millet!.id));
  }
});
