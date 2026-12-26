import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { addDays, timeInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { createFood, searchFoods } from "@/server/foods";
import { setMealStatus } from "@/server/meal-status";
import { deleteMeal, MealSettledError, saveMeal } from "@/server/plan";
import { getStock, MealDeletedError, type NewChange, recordChange, setTracking, voidChange } from "@/server/stock";
import { seeded } from "../unit/seeded";
import { startDatabase, whileLocked } from "./auth-helpers";
import { grams, newDish, newHousehold, outcome, plan } from "./plan-helpers";
import { clock, gramsOf, ledgerOf } from "./stock-helpers";

const TODAY = "2026-12-30";
const later = (days: number) => clock(addDays(TODAY, days), "12:00");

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
  await setTracking(home, milk, "simple");
  return () => void vi.useRealTimers();
});

const check = (amount: number, foodId = rice) => recordChange(home, { reason: "check", foodId, grams: amount });
const say = (state: "have" | "low" | "out", foodId = milk) => recordChange(home, { reason: "check", foodId, state });
const buy = (amount: number | null, foodId = rice, reason: "bought" | "scan" = "bought") => recordChange(home, { reason, foodId, grams: amount });
const stockOf = async (foodId: string) => (await getStock(home, [foodId])).get(foodId)!;
const snack = (amount: number, date = TODAY, foodId = rice) =>
  saveMeal(home, { type: "food", date, slot: "snack", foodId, gramsByPerson: { [home.personId]: amount } });
const last = async () => (await ledgerOf(home)).at(-1)!;

describe("the stock", () => {
  test("is what was checked, bought and used since", async () => {
    await check(500);
    clock(TODAY, "13:00");
    const cooked = await snack(200);
    await setMealStatus(home, cooked, "cooked");
    clock(TODAY, "14:00");
    const now = new Date();
    await buy(300);
    expect(await stockOf(rice)).toEqual({ grams: 600, state: null, confirmedAt: now, doubtful: false });
    await setMealStatus(home, cooked, "skipped");
    expect(await gramsOf(home, rice)).toBe(800);
  });

  test("lists every food that anything is known about, also one that a meal has used up to now", async () => {
    const bread = await createFood(home, { name: "Brot", section: "vorrat", per100g: { kcal: 250, protein: 8, fat: 1, carbs: 50 } });
    await createFood(home, { name: "Mehl", section: "vorrat", per100g: { kcal: 350, protein: 10, fat: 1, carbs: 70 } });
    await say("low");
    await voidChange(home, await check(100));
    await snack(50, TODAY, bread);
    expect([...(await getStock(home)).keys()]).toEqual([milk]);
    clock(TODAY, "17:00");
    expect(new Set((await getStock(home)).keys())).toEqual(new Set([milk, bread]));
    later(1);
    expect(new Set((await getStock(home)).keys())).toEqual(new Set([milk, bread]));
  });

  test("of a food that nobody has ever checked is unknown", async () => {
    expect(await stockOf(rice)).toEqual({ grams: 0, state: null, confirmedAt: null, doubtful: true });
    expect(await getStock(home, [])).toEqual(new Map());
  });

  test("follows the household's own section, and becomes doubtful after its days", async () => {
    await check(500);
    later(13);
    expect(await stockOf(rice)).toMatchObject({ grams: 500, doubtful: false });
    later(14);
    expect(await stockOf(rice)).toMatchObject({ grams: 500, doubtful: true });
    await db.execute(sql`update food_pref set section = 'gewuerze_oel' where food_id = ${rice}`);
    expect(await stockOf(rice)).toMatchObject({ doubtful: false });
  });

  test("of a shared food is each household's own", async () => {
    const [shared] = await db
      .insert(food)
      .values({ sourceId: 1, name: "Nudeln", section: "vorrat", tracking: "amount", kcal: 350, protein: 12, fat: 1, carbs: 70 })
      .returning();
    try {
      const id = await check(500, shared!.id);
      await expect(voidChange(neighbours, id)).rejects.toThrow(NotFoundError);
      await recordChange(neighbours, { reason: "check", foodId: shared!.id, grams: 90 });
      await setTracking(neighbours, shared!.id, "simple");
      expect(await stockOf(shared!.id)).toMatchObject({ grams: 500, state: null });
      expect((await getStock(neighbours)).get(shared!.id)).toMatchObject({ grams: 0, state: "have" });
    } finally {
      await db.execute(sql`delete from stock_change`);
      await db.delete(food).where(sql`id = ${shared!.id}`);
    }
  });
});

describe("a purchase", () => {
  test("adds to what is known, and starts anew when that is doubtful", async () => {
    await buy(300);
    expect(await last()).toMatchObject({ mode: "set", grams: 300, state: null, reason: "bought" });
    await buy(500, rice, "scan");
    expect(await last()).toMatchObject({ mode: "delta", grams: 500, reason: "scan" });
    expect(await gramsOf(home, rice)).toBe(800);
    later(20);
    await buy(100);
    expect(await last()).toMatchObject({ mode: "set", grams: 100 });
    expect(await stockOf(rice)).toMatchObject({ grams: 100, doubtful: false });
  });

  test("after a dinner that used more than there was starts anew, before the dinner is settled", async () => {
    await check(100);
    await snack(200);
    clock(TODAY, "18:00");
    await buy(500);
    expect(await last()).toMatchObject({ mode: "set", grams: 500 });
    later(1);
    expect(await stockOf(rice)).toMatchObject({ grams: 500, doubtful: false });
  });

  test("of a simply tracked food says that it is there, whatever it weighs", async () => {
    for (const amount of [1000, null]) {
      await say("out");
      await buy(amount, milk, "scan");
      expect(await last()).toMatchObject({ mode: "set", grams: null, state: "have", reason: "scan" });
      expect(await stockOf(milk)).toMatchObject({ state: "have", doubtful: false });
    }
  });

  test("twice at once on doubtful stock counts twice", async () => {
    await buy(1);
    later(20);
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from food_pref for update`, async (waiting) => {
      results = [buy(300), buy(500)];
      await waiting(2);
    });
    await Promise.all(results);
    expect(await gramsOf(home, rice)).toBe(800);
  });

  test("that had to wait for a check comes after it", async () => {
    await check(100);
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from food_pref for update`, async (waiting) => {
      results = [check(50)];
      await waiting(1);
      results.push(buy(300));
      await waiting(2);
      clock(TODAY, "12:01");
    });
    await Promise.all(results);
    expect(await gramsOf(home, rice)).toBe(350);
    expect((await last()).at).toEqual(timeInZurich(TODAY, "12:01"));
  });

  test("is undone together with the change that it is part of", async () => {
    await check(500);
    const work = db.transaction(async (tx) => {
      const id = await recordChange(home, { reason: "bought", foodId: rice, grams: 300 }, tx);
      await voidChange(home, id, tx);
      await recordChange(home, { reason: "scan", foodId: rice, grams: 400 }, tx);
      throw new Error("The list could not be saved");
    });
    await expect(work).rejects.toThrow("The list");
    expect(await ledgerOf(home)).toHaveLength(1);
  });
});

describe("what does not fit the food", () => {
  test("is refused, as somebody has switched it meanwhile", async () => {
    await expect(check(100, milk)).rejects.toThrow(ConflictError);
    await expect(say("have", rice)).rejects.toThrow(ConflictError);
    await expect(buy(null)).rejects.toThrow(ConflictError);
    expect(await ledgerOf(home)).toEqual([]);
  });

  test.each<[string, object]>([
    ["a negative check", { reason: "check", grams: -1 }],
    ["no number", { reason: "check", grams: Number.NaN }],
    ["an endless amount", { reason: "bought", grams: Infinity }],
    ["buying nothing", { reason: "bought", grams: 0 }],
    ["returning something", { reason: "scan", grams: -5 }],
    ["a typing error", { reason: "check", grams: 100_000_000 }],
    ["both kinds at once", { reason: "check", grams: 5, state: "low" }],
    ["neither", { reason: "check" }],
    ["buying a state", { reason: "bought", state: "low" }],
    ["an unknown state", { reason: "check", state: "full" }],
    ["cooking without a meal", { reason: "cooked", grams: 5 }],
  ])("%s is no change", async (_name, wrong) => {
    await expect(recordChange(home, { foodId: rice, ...wrong } as NewChange)).rejects.toThrow(ZodError);
  });
});

describe("undoing", () => {
  test("a change brings back the stock before it, and again changes nothing", async () => {
    await check(500);
    const before = await stockOf(rice);
    clock(TODAY, "13:00");
    const id = await buy(300);
    await voidChange(home, id);
    const [voided] = (await ledgerOf(home)).slice(-1);
    clock(TODAY, "14:00");
    await voidChange(home, id.toUpperCase());
    expect(await last()).toEqual(voided);
    expect(await stockOf(rice)).toEqual(before);
  });

  test("a tick before a scan lets the scan start anew, too", async () => {
    await check(500);
    later(20);
    const tick = await buy(300);
    await voidChange(home, tick);
    await buy(1000, rice, "scan");
    expect(await gramsOf(home, rice)).toBe(1000);
  });

  test("a deduction goes through the meal", async () => {
    await check(500);
    const meal = await snack(200);
    await setMealStatus(home, meal, "cooked");
    const { id } = await last();
    await expect(voidChange(home, id)).rejects.toThrow(MealSettledError);
    expect(await gramsOf(home, rice)).toBe(300);
    await setMealStatus(home, meal, "skipped");
    await voidChange(home, id);
    expect(await gramsOf(home, rice)).toBe(500);
    await setMealStatus(home, meal, "cooked");
    await deleteMeal(home, meal, { version: 1, withLeftovers: false });
    // Nobody can set the meal back any more.
    await expect(voidChange(home, (await last()).id)).rejects.toThrow(MealDeletedError);
  });
});

describe("switching the way of tracking", () => {
  test("to simple keeps what is known", async () => {
    for (const [amount, state] of [[500, "have"], [1, "have"], [0.9, "out"], [0, "out"]] as const) {
      await check(amount);
      await setTracking(home, rice, "simple");
      expect(await stockOf(rice)).toEqual({ grams: 0, state, confirmedAt: new Date(), doubtful: false });
      await setTracking(home, rice, "amount");
      expect(await stockOf(rice)).toEqual({ grams: 0, state: null, confirmedAt: null, doubtful: true });
    }
  });

  test("to simple says nothing about doubtful stock", async () => {
    const unknown = { grams: 0, state: null, confirmedAt: null, doubtful: true };
    await setTracking(home, rice, "simple");
    expect(await stockOf(rice)).toEqual(unknown);
    await setTracking(home, rice, "amount");
    await check(500);
    later(14);
    await setTracking(home, rice, "simple");
    expect(await stockOf(rice)).toEqual(unknown);
  });

  test("there and back starts as unknown, whatever was said before", async () => {
    const unknown = { grams: 0, state: null, confirmedAt: null, doubtful: true };
    const both = async () => {
      for (const tracking of ["amount", "simple"] as const) {
        await setTracking(home, milk, tracking);
        expect(await stockOf(milk), tracking).toEqual(unknown);
      }
    };
    await say("have");
    await setTracking(home, milk, "amount");
    await setMealStatus(home, await snack(500, TODAY, milk), "cooked");
    await setTracking(home, milk, "simple");
    expect(await stockOf(milk)).toEqual(unknown);
    await both();
    // The other way round, with an amount that has become doubtful.
    await check(500);
    later(14);
    await setTracking(home, rice, "simple");
    await setTracking(home, rice, "amount");
    expect(await stockOf(rice)).toEqual(unknown);
    await buy(300);
    expect(await stockOf(rice)).toMatchObject({ grams: 300, doubtful: false });
  });

  test("counts tonight's dinner, which is over but not settled", async () => {
    await check(200);
    await snack(200);
    clock(TODAY, "18:00");
    await setTracking(home, rice, "simple");
    expect(await stockOf(rice)).toMatchObject({ state: "out", doubtful: false });
    later(1);
    expect(await stockOf(rice)).toMatchObject({ state: "out", doubtful: false });
  });

  test("to what it is already changes nothing, also twice at once", async () => {
    await check(500);
    await setTracking(home, rice, "amount");
    expect(await gramsOf(home, rice)).toBe(500);
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from food_pref for update`, async (waiting) => {
      results = [setTracking(home, rice, "simple"), setTracking(home, rice, "simple")];
      await waiting(2);
    });
    await Promise.all(results);
    expect(await ledgerOf(home)).toHaveLength(2);
    expect((await searchFoods(home, "Reis"))[0]).toMatchObject({ tracking: "simple" });
  });

  test("is refused for anything else", async () => {
    await expect(setTracking(home, rice, "weekly" as never)).rejects.toThrow(ZodError);
  });
});

test("another household finds nothing and reaches nothing", async () => {
  const id = await check(500);
  const attempts: Record<string, () => Promise<unknown>> = {
    stock: () => getStock(neighbours, [rice]),
    check: () => recordChange(neighbours, { reason: "check", foodId: rice, grams: 5 }),
    purchase: () => recordChange(neighbours, { reason: "bought", foodId: rice, grams: 5 }),
    undo: () => voidChange(neighbours, id),
    switch: () => setTracking(neighbours, rice, "simple"),
    "unknown food": () => getStock(home, [crypto.randomUUID()]),
    "unknown change": () => voidChange(home, crypto.randomUUID()),
  };
  for (const [name, attempt] of Object.entries(attempts)) await expect(attempt(), name).rejects.toThrow(NotFoundError);
  expect(await getStock(neighbours)).toEqual(new Map());
  expect(await gramsOf(home, rice)).toBe(500);
  expect(await db.execute(sql`select 1 from food_pref where household_id = ${neighbours.householdId}`)).toHaveLength(0);
});

describe("the database itself refuses", () => {
  const row = (columns: string, values: string) =>
    sql.raw(`insert into stock_change (household_id, food_id, at, ${columns}) select household_id, id, now(), ${values} from food where name = 'Reis'`);
  test.each([
    ["stock_change_mode", "mode, reason", "'delta', 'cooked'"],
    ["stock_change_mode", "mode, reason, grams, state", "'set', 'check', 5, 'low'"],
    ["stock_change_mode", "mode, reason, state", "'delta', 'bought', 'have'"],
    ["stock_change_mode", "mode, reason, grams", "'add', 'bought', 5"],
    ["stock_change_state", "mode, reason, state", "'set', 'check', 'full'"],
    ["stock_change_reason", "mode, reason, grams", "'delta', 'gift', 5"],
    ["stock_change_reason", "mode, reason, grams", "'delta', 'check', 5"],
    ["stock_change_reason", "mode, reason, grams", "'set', 'check', -5"],
    ["stock_change_reason", "mode, reason, grams", "'set', 'cooked', 5"],
    ["stock_change_reason", "mode, reason, grams", "'delta', 'cooked', 5"],
    ["stock_change_reason", "mode, reason, grams", "'delta', 'bought', -5"],
    ["stock_change_reason", "mode, reason, grams", "'set', 'scan', 0"],
    ["stock_change_reason", "mode, reason, state", "'set', 'bought', 'low'"],
    ["stock_change_reason", "mode, reason", "'set', 'bought'"],
    ["stock_change_reason", "mode, reason", "'set', 'scan'"],
    ["stock_change_finite", "mode, reason, grams", "'set', 'check', 'NaN'"],
    ["stock_change_finite", "mode, reason, grams", "'delta', 'cooked', '-Infinity'"],
  ])("%s: %s = %s", async (constraint, columns, values) => {
    await expect(db.execute(row(columns, values))).rejects.toMatchObject({ constraint });
  });

  test("a second deduction for the same meal and food, until the first is voided", async () => {
    const meal = await snack(200);
    await setMealStatus(home, meal, "cooked");
    const again = () => db.execute(row("meal_id, mode, reason, grams", `'${meal}', 'delta', 'cooked', -200`));
    await expect(again()).rejects.toMatchObject({ constraint: "stock_change_one_deduction" });
    await db.execute(sql`update stock_change set voided_at = now()`);
    await again();
  });
});

describe("any sequence of changes", () => {
  type Entry = { at: number; set?: number; delta?: number; isPurchase?: boolean; gone?: boolean };
  type PlannedSnack = { id: string; date: string; amount: number; status: "planned" | "cooked" | "skipped"; entry: Entry | null };
  const DAYS_14 = 14 * 86_400_000;

  /** What a person with a notebook would say: the grams, and whether to trust them. */
  function replay(entries: Entry[], now: number) {
    let [there, until, isKnown] = [0, 0, false];
    const isTrusted = (at: number) => isKnown && there > -0.0005 && (there < 0.9995 || at < until);
    for (const { at, set, delta = 0, isPurchase } of entries.filter(({ gone }) => !gone).toSorted((a, b) => a.at - b.at)) {
      const isRenewed = set !== undefined || (isPurchase && isTrusted(at));
      if (isRenewed) [until, isKnown] = [Math.max(until, at + DAYS_14), true];
      there = set ?? there + delta;
    }
    return { grams: Math.max(0, there), doubtful: !isTrusted(now) };
  }

  // Hundreds of queries, one after the other, need longer on a busy machine.
  test.each([1, 2, 3, 4, 5, 6])("gives what a simple replay gives, seed %i", { timeout: 30_000 }, async (seed) => {
    const random = seeded(seed);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    const pick = <T>(some: T[]): T | undefined => some[upTo(some.length - 1)];
    // Over the end of March, when the clocks change.
    let now = clock("2027-03-20", "07:00").getTime();
    const entries: Entry[] = [];
    const undoable: { id: string; entry: Entry }[] = [];
    const meals: PlannedSnack[] = [];
    const endOf = ({ date }: PlannedSnack) => timeInZurich(date, "17:00").getTime();
    const dayOf = (time: number) => new Date(time).toLocaleDateString("sv", { timeZone: "Europe/Zurich" });
    /** What everybody would write down by now for meals that nobody has marked. */
    const pending = () => meals.filter((meal) => meal.status === "planned" && endOf(meal) <= now);
    const all = (): Entry[] => [...entries, ...pending().map((meal) => ({ at: endOf(meal), delta: -meal.amount }))];
    /** Purchases after it, until somebody has looked, are all that is sure if nothing before them is any more. */
    const strikeOut = (entry: Entry) => {
      entry.gone = true;
      const left = all().filter(({ gone }) => !gone).toSorted((a, b) => a.at - b.at);
      for (const [i, later] of left.entries()) {
        if (later.at < entry.at) continue;
        if (later.set !== undefined) break;
        if (later.isPurchase && replay(left.slice(0, i), later.at).doubtful) [later.set, later.delta] = [later.delta, undefined];
      }
    };
    const settle = () => {
      for (const meal of pending().filter(({ date }) => date < dayOf(now))) {
        meal.entry = { at: endOf(meal), delta: -meal.amount };
        meal.status = "cooked";
        entries.push(meal.entry);
      }
    };

    for (let step = 0; step < 40; step++) {
      now += 1 + upTo(20 * 3_600_000);
      vi.setSystemTime(now);
      const amount = 1 + upTo(4000) / 10;
      const action = pick(["plan", "plan", "plan", "mark", "mark", "mark", "check", "buy", "buy", "undo", "nothing"])!;
      const meal = pick(meals);
      if (action === "plan") {
        const date = addDays(dayOf(now), upTo(4) - 1);
        meals.push({ id: await snack(amount, date), date, amount, status: "planned", entry: null });
      } else if (action === "mark" && meal) {
        const status = pick(["planned", "cooked", "skipped"] as const as unknown as PlannedSnack["status"][])!;
        await setMealStatus(home, meal.id, status);
        if (status !== meal.status) {
          if (meal.entry) meal.entry.gone = true;
          meal.entry = status === "cooked" ? { at: Math.min(now, endOf(meal)), delta: -meal.amount } : null;
          meal.status = status;
          if (meal.entry) entries.push(meal.entry);
        }
      } else if (action === "check") {
        const entry = { at: now, set: pick([0, amount])! };
        undoable.push({ id: await check(entry.set), entry });
        entries.push(entry);
      } else if (action === "buy") {
        const isDoubtful = replay(all(), now).doubtful;
        const entry: Entry = { at: now, isPurchase: true, ...(isDoubtful ? { set: amount } : { delta: amount }) };
        undoable.push({ id: await buy(amount), entry });
        entries.push(entry);
      } else if (action === "undo" && undoable.length > 0) {
        const { id, entry } = pick(undoable)!;
        await voidChange(home, id);
        if (!entry.gone) strikeOut(entry);
      }
      // Reading settles what is over. Not reading for a while must not change anything either.
      if (random() < 0.6) {
        const expected = replay(all(), now);
        const { grams: there, doubtful } = await stockOf(rice);
        expect({ step, action, there, doubtful }).toEqual({ step, action, there: expect.closeTo(expected.grams, 2), doubtful: expected.doubtful });
        settle();
        expect(await gramsOf(home, rice)).toBeCloseTo(expected.grams, 2);
      }
    }
    expect((await ledgerOf(home)).length).toBeGreaterThan(12);
  });
});

test("two dishes with the same foods in another order, and somebody who buys them, do not block each other", async () => {
  const flour = await createFood(home, { name: "Mehl", section: "vorrat", per100g: { kcal: 350, protein: 10, fat: 1, carbs: 70 } });
  await check(1000);
  await check(1000, flour);
  const lines = [grams(100, rice), grams(200, flour)];
  const cook = async (recipeLines: typeof lines) =>
    plan(home, { date: TODAY, recipeId: await newDish(home, recipeLines), eaters: [home.personId], servingsToCook: 2 });
  const [one, other] = [await cook(lines), await cook(lines.toReversed())];
  const [first] = [rice, flour].sort();
  let results: Promise<unknown>[] = [];
  // Everybody stops at the first food.
  await whileLocked(sql`select 1 from food_pref where food_id = ${first} for update`, async (waiting) => {
    results = [one, other].map((id) => outcome(setMealStatus(home, id, "cooked")));
    results.push(outcome(buy(50)), outcome(buy(50, flour)));
    await waiting(3);
  });
  expect(await Promise.all(results)).toEqual(Array(4).fill("done"));
  expect([await gramsOf(home, rice), await gramsOf(home, flour)]).toEqual([850, 650]);
});
