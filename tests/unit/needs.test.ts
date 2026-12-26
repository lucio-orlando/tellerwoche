import { describe, expect, test } from "vitest";
import { type ListedFood, needsOf, type PlannedLine, toBuy, wantedItems } from "@/domain/needs";
import { type Item, mergeItems } from "@/domain/shopping-merge";
import { currentStock, type Stock, type StockChange } from "@/domain/stock";
import { seeded } from "./seeded";

const RICE: ListedFood = { id: "rice", name: "Reis", section: "vorrat", tracking: "amount" };
const MILK: ListedFood = { id: "milk", name: "Milch", section: "milch_eier", tracking: "simple" };
const RANGE = { startDate: "2027-01-04", endDate: "2027-01-10" };

const planned = (given: Partial<PlannedLine> = {}): PlannedLine => ({
  mealId: "m1", date: "2027-01-05", food: RICE, text: "200 g Basmatireis", grams: 200, ...given,
});
const stock = (given: Partial<Stock> = {}): Stock => ({
  grams: 0, state: null, confirmedAt: null, doubtful: false, ...given,
});
const wantedFor = (lines: PlannedLine[], stocks: Record<string, Stock> = {}, regular: ListedFood[] = []) =>
  wantedItems(needsOf(lines, regular, RANGE), new Map(Object.entries(stocks)));

describe("toBuy", () => {
  test.each([
    [0, 500, 200, false, 300],
    [200, 500, 300, false, 400],
    [0, 500, 900, false, 0],
    [0, 500, 900, true, 500],
    [800, 500, 0, false, 500],
    [800, 500, 900, false, 400],
    [0, 0.1 + 0.2, 0.3, false, 0],
  ])("before %d, in range %d, stock %d, doubtful %s: %d", (neededBefore, neededInRange, grams, doubtful, expected) => {
    expect(toBuy({ neededBefore, neededInRange, stock: grams, doubtful })).toBe(expected);
  });
});

describe("needsOf", () => {
  test("adds up a food over all meals, with the days before the range apart", () => {
    const lines = [
      planned({ mealId: "m3", grams: 300, date: "2027-01-10" }),
      planned({ mealId: "m2", grams: 0.1, date: "2027-01-04" }),
      planned({ mealId: "m2", grams: 0.2, date: "2027-01-04" }),
      planned({ mealId: "m1", grams: 150, date: "2027-01-03" }),
      planned({ mealId: "m4", grams: 999, date: "2027-01-11" }),
    ];
    expect(needsOf(lines, [], RANGE)).toEqual({
      foods: [{ food: RICE, neededBefore: 150, neededInRange: 300.3, mealIds: ["m2", "m3"] }],
      lines: [],
    });
  });

  test("keeps lines without a food or weight apart, under their own text", () => {
    const loose = [
      planned({ mealId: "m1", grams: null, text: "etwas Reis" }),
      planned({ mealId: "m2", grams: null, food: null, text: "Zauberpulver" }),
      planned({ mealId: "m2", grams: 20, food: null, text: "20 g Feenstaub" }),
    ];
    expect(needsOf([...loose, planned({ grams: null, date: "2027-01-03" })], [], RANGE)).toEqual({
      foods: [],
      lines: [
        { foodId: null, text: "etwas Reis", grams: null, section: "vorrat", mealIds: ["m1"] },
        { foodId: null, text: "Zauberpulver", grams: null, section: "sonstiges", mealIds: ["m2"] },
        { foodId: null, text: "20 g Feenstaub", grams: null, section: "sonstiges", mealIds: ["m2"] },
      ],
    });
  });

  test("needs no weight for a simply tracked food", () => {
    const lines = [planned({ food: MILK, grams: null }), planned({ food: MILK, grams: 200, mealId: "m2" })];
    expect(needsOf(lines, [], RANGE)).toEqual({
      foods: [{ food: MILK, neededBefore: 0, neededInRange: 0, mealIds: ["m1", "m2"] }],
      lines: [],
    });
  });

  test("lists regular foods once, planned or not", () => {
    const { foods } = needsOf([planned()], [RICE, MILK], RANGE);
    expect(foods.map(({ food, mealIds }) => [food.id, mealIds])).toEqual([["rice", ["m1"]], ["milk", []]]);
  });
});

describe("wantedItems", () => {
  test("two recipes with 200 g and 300 g become one item of 500 g for both meals", () => {
    const lines = [planned(), planned({ mealId: "m2", grams: 300, text: "Reis" })];
    const wanted = [{ foodId: "rice", text: "Reis", grams: 500, section: "vorrat", mealIds: ["m1", "m2"] }];
    expect(wantedFor(lines, { rice: stock() })).toEqual(wanted);
    expect(wantedFor(lines, { rice: stock({ grams: 120 }) })).toEqual([{ ...wanted[0], grams: 380 }]);
    expect(wantedFor(lines, { rice: stock({ grams: 500 }) })).toEqual([]);
  });

  test("does not count on a stock that is doubtful or unknown", () => {
    expect(wantedFor([planned()], { rice: stock({ grams: 900, doubtful: true }) })).toMatchObject([{ grams: 200 }]);
    expect(wantedFor([planned()])).toMatchObject([{ grams: 200 }]);
    expect(wantedFor([planned({ food: MILK })])).toMatchObject([{ foodId: "milk" }]);
  });

  test.each([
    ["have", false, false, false],
    ["have", true, true, false],
    ["low", false, true, true],
    ["out", false, true, true],
    ["out", true, true, true],
    [null, true, true, false],
  ] as const)("milk that is %s, doubtful %s: %s if planned, %s if regular", (state, doubtful, ifPlanned, ifRegular) => {
    const milk = [{ foodId: "milk", text: "Milch", grams: null, section: "milch_eier" }];
    const stocks = { milk: stock({ state, doubtful }) };
    const lines = [planned({ food: MILK })];
    expect(wantedFor(lines, stocks)).toEqual(ifPlanned ? [{ ...milk[0], mealIds: ["m1"] }] : []);
    expect(wantedFor([], stocks, [MILK])).toEqual(ifRegular ? [{ ...milk[0], mealIds: [] }] : []);
  });

  test("leaves out what only the meals before the range need", () => {
    const lines = [planned({ date: "2027-01-03" }), planned({ date: "2027-01-03", food: MILK })];
    expect(wantedFor(lines, { rice: stock(), milk: stock({ state: "out" }) })).toEqual([]);
  });

  test("leaves out a regular food by amount that nobody has planned", () => {
    expect(wantedFor([], { rice: stock({ doubtful: true }) }, [RICE])).toEqual([]);
  });
});

test("buying, undoing and planning at random never count anything twice", () => {
  const random = seeded(16);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  for (let run = 0; run < 300; run++) {
    const now = new Date("2027-01-04T10:00:00Z");
    const ledger: StockChange[] = [];
    const record = (mode: "set" | "delta", grams: number) => {
      const seq = ledger.length;
      ledger.push({ id: `s${seq}`, seq, at: now, mode, grams, state: null, reason: "bought", voidedAt: null });
      return `s${seq}`;
    };
    const riceStock = () => currentStock(ledger, RICE, now);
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
        if (change) change.voidedAt = now;
        items = items.map((some) => (some === item ? { ...item, state: "needed", stockChangeId: null } : some));
        expect(riceStock().grams).toBeCloseTo(before - (item.grams ?? 0), 2);
      }

      const settled = items.filter(({ state }) => state === "bought");
      const { create, update, remove } = mergeItems(items, wantedFor(lines, { rice: riceStock() }));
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
