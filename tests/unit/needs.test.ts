import { describe, expect, test } from "vitest";
import { needsOf, type RegularFood, toBuy, wantedItems } from "@/domain/needs";
import type { ListedFood, PlannedLine } from "@/domain/planned";
import { type Item, mergeItems } from "@/domain/shopping-merge";
import { currentStock, type Stock, type StockChange } from "@/domain/stock";
import type { Portion } from "@/domain/units";
import { seeded } from "./seeded";

const RICE: ListedFood = { id: "rice", name: "Reis", section: "vorrat", tracking: "amount" };
const MILK: ListedFood = { id: "milk", name: "Milch", section: "milch_eier", tracking: "simple" };
const REGULAR_RICE: RegularFood = { ...RICE, usualGrams: 1000 };
const REGULAR_MILK: RegularFood = { ...MILK, usualGrams: null };
/** Monday morning, for a list until Sunday. */
const NOW = new Date("2027-01-04T06:00:00Z");
const UNTIL = { endDate: "2027-01-10", now: NOW };

const planned = (given: Partial<PlannedLine> = {}): PlannedLine => ({
  mealId: "m1", date: "2027-01-05", slot: "abendessen", food: RICE, text: "200 g Basmatireis", grams: 200, ...given,
});
const stock = (given: Partial<Stock> = {}): Stock => ({
  grams: 0, state: null, confirmedAt: NOW, doubtful: false, ...given,
});
const wantedFor = (lines: PlannedLine[], stocks: Record<string, Stock> = {}, regular: RegularFood[] = [], portions: Portion[] = []) =>
  wantedItems(needsOf(lines, regular, UNTIL), new Map(Object.entries(stocks)), new Map([["rice", portions]]));

test.each([
  [500, 200, false, 300],
  [700, 300, false, 400],
  [500, 900, false, 0],
  [500, 900, true, 500],
  [1300, 0, false, 1300],
  [0.1 + 0.2, 0.3, false, 0],
])("toBuy: need %d, stock %d, doubtful %s: %d", (needed, grams, doubtful, expected) => {
  expect(toBuy({ needed, stock: grams, doubtful })).toBe(expected);
});

describe("needsOf", () => {
  test("adds up a food over all meals from now to the last day", () => {
    const lines = [
      planned({ mealId: "m3", grams: 300, date: "2027-01-10" }),
      planned({ mealId: "m2", grams: 0.1, date: "2027-01-04" }),
      planned({ mealId: "m2", grams: 0.2, date: "2027-01-04" }),
      planned({ mealId: "m4", grams: 999, date: "2027-01-11" }),
    ];
    expect(needsOf(lines, [], UNTIL)).toEqual({
      foods: [{ food: RICE, needed: 300.3, usualGrams: null, mealIds: ["m2", "m3"] }],
      lines: [],
    });
  });

  test("leaves out meals from their usual end on", () => {
    const lines = [
      planned({ date: "2027-01-03" }),
      planned({ mealId: "m2", date: "2027-01-04", slot: "fruehstueck", grams: 50 }),
      planned({ mealId: "m2", date: "2027-01-04", slot: "fruehstueck", grams: null, text: "Zimt" }),
    ];
    const mealsAt = (time: string) => {
      const { foods, lines: loose } = needsOf(lines, [], { ...UNTIL, now: new Date(`2027-01-04T${time}Z`) });
      return [...foods, ...loose].map(({ mealIds }) => mealIds);
    };
    expect(mealsAt("08:59:59")).toEqual([["m2"], ["m2"]]);
    expect(mealsAt("09:00:00")).toEqual([]);
  });

  test("keeps lines without a food or weight apart, under their own text", () => {
    const loose = [
      planned({ mealId: "m1", grams: null, text: "etwas Reis" }),
      planned({ mealId: "m2", grams: null, food: null, text: "Zauberpulver" }),
      planned({ mealId: "m2", grams: 20, food: null, text: "20 g Feenstaub" }),
    ];
    expect(needsOf([...loose, planned({ grams: null, date: "2027-01-11" })], [], UNTIL)).toEqual({
      foods: [],
      lines: [
        { foodId: null, text: "etwas Reis", grams: null, plannedGrams: null, section: "vorrat", mealIds: ["m1"] },
        { foodId: null, text: "Zauberpulver", grams: null, plannedGrams: null, section: "sonstiges", mealIds: ["m2"] },
        { foodId: null, text: "20 g Feenstaub", grams: null, plannedGrams: null, section: "sonstiges", mealIds: ["m2"] },
      ],
    });
  });

  test("needs no weight for a simply tracked food", () => {
    const lines = [planned({ food: MILK, grams: null }), planned({ food: MILK, grams: 200, mealId: "m2" })];
    expect(needsOf(lines, [], UNTIL)).toEqual({
      foods: [{ food: MILK, needed: 0, usualGrams: null, mealIds: ["m1", "m2"] }],
      lines: [],
    });
  });

  test("adds up a simply tracked food as well, to say how much the plan needs", () => {
    const lines = [planned({ food: MILK, grams: 150 }), planned({ food: MILK, grams: 200, mealId: "m2" })];
    expect(needsOf(lines, [], UNTIL).foods).toEqual([{ food: MILK, needed: 350, usualGrams: null, mealIds: ["m1", "m2"] }]);
    expect(wantedFor(lines)).toMatchObject([{ foodId: "milk", grams: null, plannedGrams: 350 }]);
    expect(wantedFor([planned()])).toMatchObject([{ foodId: "rice", grams: 200, plannedGrams: null }]);
  });

  test("lists regular foods once, planned or not", () => {
    expect(needsOf([planned()], [REGULAR_RICE, REGULAR_MILK], UNTIL).foods).toEqual([
      { food: RICE, needed: 200, usualGrams: 1000, mealIds: ["m1"] },
      { food: MILK, needed: 0, usualGrams: null, mealIds: [] },
    ]);
  });
});

describe("wantedItems", () => {
  test("two recipes with 200 g and 300 g become one item of 500 g for both meals", () => {
    const lines = [planned(), planned({ mealId: "m2", grams: 300, text: "Reis" })];
    const wanted = [{ foodId: "rice", text: "Reis", grams: 500, plannedGrams: null, section: "vorrat", mealIds: ["m1", "m2"] }];
    expect(wantedFor(lines, { rice: stock() })).toEqual(wanted);
    expect(wantedFor(lines, { rice: stock({ grams: 120 }) })).toEqual([{ ...wanted[0], grams: 380 }]);
    expect(wantedFor(lines, { rice: stock({ grams: 500 }) })).toEqual([]);
  });

  test("does not count on a stock that is doubtful or unknown", () => {
    expect(wantedFor([planned()], { rice: stock({ grams: 900, doubtful: true }) })).toMatchObject([{ grams: 200 }]);
    expect(wantedFor([planned()])).toMatchObject([{ grams: 200 }]);
    expect(wantedFor([planned({ food: MILK })])).toMatchObject([{ foodId: "milk" }]);
  });

  test("lists what the last meal lacks", () => {
    const days = ["04", "05", "06", "07", "08"];
    const loaves = days.map((day) => planned({ mealId: day, date: `2027-01-${day}`, grams: 1.5 }));
    expect(wantedFor(loaves, { rice: stock({ grams: 7 }) })).toMatchObject([{ grams: 0.5 }]);
  });

  test("lists however little is needed, but not what is missing through decimals", () => {
    const yeast = [planned({ grams: 0.5 })];
    expect(wantedFor(yeast, { rice: stock() })).toMatchObject([{ grams: 0.5 }]);
    expect(wantedFor(yeast, { rice: stock({ grams: 900, doubtful: true }) })).toMatchObject([{ grams: 0.5 }]);
    expect(wantedFor(yeast, { rice: stock({ grams: 0.2 }) })).toMatchObject([{ grams: 0.3 }]);
    expect(wantedFor(yeast, { rice: stock({ grams: 0.499 }) })).toEqual([]);
    expect(wantedFor([planned({ grams: 1.5 })], { rice: stock({ grams: 1 }) })).toMatchObject([{ grams: 0.5 }]);
    expect(wantedFor([planned()], { rice: stock({ grams: 199.01 }) })).toEqual([]);
    expect(wantedFor([planned()], { rice: stock({ grams: 199 }) })).toMatchObject([{ grams: 1 }]);
    expect(wantedFor([planned({ grams: 0 })], { rice: stock() })).toEqual([]);
  });

  test.each([
    ["have", false, false, false],
    ["have", true, true, false],
    ["low", false, true, true],
    ["out", false, true, true],
    ["out", true, true, true],
    [null, true, true, false],
  ] as const)("milk that is %s, doubtful %s: %s if planned, %s if regular", (state, doubtful, ifPlanned, ifRegular) => {
    const milk = [{ foodId: "milk", text: "Milch", grams: null, plannedGrams: 200, section: "milch_eier" }];
    const stocks = { milk: stock({ state, doubtful }) };
    const lines = [planned({ food: MILK })];
    expect(wantedFor(lines, stocks)).toEqual(ifPlanned ? [{ ...milk[0], mealIds: ["m1"] }] : []);
    expect(wantedFor([], stocks, [REGULAR_MILK])).toEqual(ifRegular ? [{ ...milk[0], plannedGrams: null, mealIds: [] }] : []);
  });

  test("leaves out a bit of a piece that is missing, unless less than a whole one is needed", () => {
    const missing = (needed: number, there: number) =>
      wantedFor([planned({ grams: needed })], { rice: stock({ grams: there }) }, [], [{ unit: "stueck", grams: 100 }]).map(({ grams }) => grams);
    expect(missing(210, 0)).toEqual([210]);
    expect(missing(210, 200)).toEqual([]);
    expect(missing(250, 200)).toEqual([50]);
    expect(missing(10, 0)).toEqual([10]);
    expect(missing(60, 50)).toEqual([10]);
  });

  test("lists the usual amount of a regular food that is used up", () => {
    const regular = (lines: PlannedLine[], given: Partial<Stock>) =>
      wantedFor(lines, { rice: stock(given) }, [REGULAR_RICE]).map(({ grams }) => grams);
    expect(regular([], { grams: 0 })).toEqual([1000]);
    expect(regular([], { grams: 0.9 })).toEqual([1000]);
    expect(regular([], { grams: 1 })).toEqual([]);
    expect(regular([], { grams: 500, doubtful: true })).toEqual([]);
    // More was used than there was, which says that it is gone as well.
    expect(regular([], { grams: 0, doubtful: true })).toEqual([1000]);
    expect(regular([], { grams: 0, doubtful: true, confirmedAt: null })).toEqual([]);
    expect(wantedFor([], {}, [REGULAR_RICE])).toEqual([]);
    // The larger amount, not both.
    expect(regular([planned()], { grams: 0 })).toEqual([1000]);
    expect(regular([planned({ grams: 1200 })], { grams: 0 })).toEqual([1200]);
    expect(regular([planned()], { grams: 0, doubtful: true, confirmedAt: null })).toEqual([200]);
    expect(regular([planned()], { grams: 50 })).toEqual([150]);
  });

  test("lists no regular food again that was bought for less than 1 g", () => {
    const regular = (grams: number) =>
      wantedFor([planned({ grams: 0.5 })], { rice: stock({ grams }) }, [REGULAR_RICE]).map((item) => item.grams);
    expect(regular(0.5)).toEqual([]);
    expect(regular(0.2)).toEqual([1000]);
  });

  test("lists a regular food whose last meal took a little more than there was", () => {
    const row = { state: null, voidedAt: null };
    const ledger: StockChange[] = [
      { ...row, id: "a", seq: 1, at: NOW, mode: "set", grams: 50, reason: "check" },
      { ...row, id: "b", seq: 2, at: NOW, mode: "delta", grams: 150, reason: "bought" },
      ...[3, 4, 5].map((seq): StockChange => ({
        ...row, id: `${seq}`, seq, at: NOW, mode: "delta", grams: -66.667, reason: "cooked",
      })),
    ];
    const rice = currentStock(ledger, RICE, NOW);
    expect(rice).toMatchObject({ grams: 0, doubtful: true });
    expect(wantedFor([], { rice }, [REGULAR_RICE])).toMatchObject([{ grams: 1000 }]);
  });
});

test("buying, undoing and planning at random never count anything twice", () => {
  const random = seeded(16);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  for (let run = 0; run < 300; run++) {
    const ledger: StockChange[] = [];
    const record = (mode: "set" | "delta", grams: number) => {
      const seq = ledger.length;
      ledger.push({ id: `s${seq}`, seq, at: NOW, mode, grams, state: null, reason: "bought", voidedAt: null });
      return `s${seq}`;
    };
    const riceStock = () => currentStock(ledger, RICE, NOW);
    let lines: PlannedLine[] = [];
    let items: Item[] = [];
    let created = 0;
    record("set", upTo(300) / 10);

    for (let step = 0; step < 15; step++) {
      const [before, item] = [riceStock().grams, items[upTo(items.length - 1)]];
      const action = upTo(3);
      if (action === 0) lines = [...lines, planned({ mealId: `m${step}`, grams: 1 + upTo(9000) / 7 })];
      if (action === 1) lines = lines.toSpliced(upTo(lines.length), 1);
      if (action === 2 && item?.state === "needed") {
        const stockChangeId = record("delta", item.grams ?? 0);
        items = items.map((some) => (some === item ? { ...item, state: "bought", stockChangeId } : some));
      }
      if (action === 3 && item?.state === "bought") {
        const change = ledger.find(({ id }) => id === item.stockChangeId);
        if (change) change.voidedAt = NOW;
        items = items.map((some) => (some === item ? { ...item, state: "needed", stockChangeId: null } : some));
        expect(riceStock().grams).toBeCloseTo(before - (item.grams ?? 0), 2);
      }

      const settled = items.filter(({ state }) => state === "bought");
      const { create, update, remove } = mergeItems(items, wantedFor(lines, { rice: riceStock() }), []);
      items = items
        .filter(({ id }) => !remove.includes(id))
        .map((some) => update.find(({ id }) => id === some.id) ?? some)
        .concat(create.map((some) => ({ ...some, id: `i${created++}` })));

      const open = items.filter(({ state }) => state === "needed");
      const need = lines.reduce((sum, { grams }) => sum + (grams ?? 0), 0);
      const context = `run ${run}, step ${step}`;
      expect(items.filter(({ state }) => state === "bought"), context).toEqual(settled);
      expect(open.length, context).toBeLessThanOrEqual(1);
      expect(Math.abs((open[0]?.grams ?? 0) - Math.max(0, need - riceStock().grams)), context).toBeLessThan(1.01);
    }
  }
});
