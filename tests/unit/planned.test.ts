import { describe, expect, test } from "vitest";
import { cookedNow, deductionsOf, isOver, type ListedFood, type PlannedLine } from "@/domain/planned";
import { currentStock, type StockChange } from "@/domain/stock";

const RICE: ListedFood = { id: "rice", name: "Reis", section: "vorrat", tracking: "amount" };
const MILK: ListedFood = { id: "milk", name: "Milch", section: "milch_eier", tracking: "simple" };
// A Sunday in winter, on which dinner is over at 20:00 UTC.
const SUNDAY = "2027-01-10";
const DINNER_END = new Date("2027-01-10T20:00:00Z");

const dinner = (given: Partial<PlannedLine> = {}): PlannedLine => ({
  mealId: "m1", date: SUNDAY, slot: "abendessen", food: RICE, text: "Reis", grams: 300, ...given,
});

describe("isOver", () => {
  test("begins at the usual end of the meal", () => {
    const before = new Date(DINNER_END.getTime() - 1);
    expect([before, DINNER_END].map((now) => isOver(dinner(), now))).toEqual([false, true]);
    expect(isOver(dinner({ slot: "mittagessen" }), before)).toBe(true);
    expect(isOver(dinner({ date: "2027-01-11", slot: "fruehstueck" }), DINNER_END)).toBe(false);
    expect(isOver(dinner({ date: "2027-01-09" }), new Date("2027-01-09T23:00:00Z"))).toBe(true);
  });

  test.each([
    ["2027-03-28", "2027-03-28T18:59:59Z", "2027-03-28T19:00:00Z"],
    ["2027-10-31", "2027-10-31T19:59:59Z", "2027-10-31T20:00:00Z"],
  ])("follows the clocks on %s", (date, before, end) => {
    expect([before, end].map((now) => isOver(dinner({ date }), new Date(now)))).toEqual([false, true]);
  });
});

describe("cookedNow", () => {
  const lines = [dinner({ grams: 100 }), dinner({ grams: 200 }), dinner({ food: MILK }), dinner({ food: null })];

  test("takes off a meal as of now if it is marked before its usual end", () => {
    const now = new Date("2027-01-10T18:00:00Z");
    expect(deductionsOf(lines, now)).toEqual([]);
    expect(cookedNow(lines, now)).toMatchObject([{ mealId: "m1", foodId: "rice", grams: -300, at: now }]);
    // A check right after cooking has seen that the rice is gone.
    const at = new Date(now.getTime() + 1);
    const check: StockChange = {
      id: "s1", seq: 1, at, mode: "set", grams: 500, state: null, reason: "check", voidedAt: null,
    };
    expect(currentStock([check, ...cookedNow(lines, now)], RICE, at).grams).toBe(500);
  });

  test("takes it off as of its usual end if it is marked later", () => {
    const now = new Date("2027-01-10T21:00:00Z");
    expect(cookedNow(lines, now)).toMatchObject([{ grams: -300, at: DINNER_END }]);
    expect(cookedNow(lines, now)).toEqual(deductionsOf(lines, now));
  });
});

describe("deductionsOf", () => {
  test("takes off what the meals that are over have used, as of their end", () => {
    const planned = [
      dinner({ grams: 0.1 }), dinner({ grams: 0.2 }), dinner({ mealId: "m2", slot: "mittagessen" }),
      dinner({ mealId: "m3", date: "2027-01-11" }),
    ];
    const row = { foodId: "rice", mode: "delta", state: null, reason: "cooked", voidedAt: null };
    expect(deductionsOf(planned, DINNER_END)).toEqual([
      expect.objectContaining({ ...row, mealId: "m1", grams: -0.3, at: DINNER_END }),
      expect.objectContaining({ ...row, mealId: "m2", grams: -300, at: new Date("2027-01-10T13:00:00Z") }),
    ]);
  });

  test("knows nothing to take off for other foods and lines", () => {
    const planned = [dinner({ food: null }), dinner({ grams: null }), dinner({ grams: 0 }), dinner({ food: MILK })];
    expect(deductionsOf(planned, DINNER_END)).toEqual([]);
  });

  test("gives the same stock as after midnight, when they are in the ledger", () => {
    const row = (seq: number, at: string, grams: number): StockChange => ({
      id: `s${seq}`, seq, at: new Date(at), mode: "set", grams, state: null, reason: "check", voidedAt: null,
    });
    const now = new Date("2027-01-10T20:30:00Z");
    const pending = deductionsOf([dinner()], now);
    const settled = pending.map((deduction, i) => ({ ...deduction, seq: 100 + i }));
    // Before dinner, at its very end and after it: only the first has not seen that the rice is gone.
    for (const [at, left] of [["19:00", 500], ["20:00", 500], ["20:15", 800]] as const) {
      const check = row(1, `2027-01-10T${at}:00Z`, 800);
      const stock = currentStock([check, ...pending], RICE, now);
      expect(stock.grams).toBe(left);
      expect(currentStock([check, ...settled], RICE, now)).toEqual(stock);
    }
  });
});
