import { describe, expect, test } from "vitest";
import { SECTIONS, type Section } from "@/domain/food";
import { currentStock, type StockChange } from "@/domain/stock";
import { seeded } from "./seeded";

const RICE = { section: "vorrat", tracking: "amount" } as const;
const MILK = { section: "milch_eier", tracking: "simple" } as const;
const NOW = new Date("2027-01-10T12:00:00Z");
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

let lastSeq = 0;
function change(given: Partial<StockChange>): StockChange {
  const seq = ++lastSeq;
  const empty = { grams: null, state: null, voidedAt: null };
  return { id: `c${seq}`, seq, at: NOW, mode: "set", reason: "check", ...empty, ...given };
}
const set = (grams: number, more: Partial<StockChange> = {}) => change({ grams, at: daysAgo(3), ...more });
const cook = (grams: number, more: Partial<StockChange> = {}) =>
  change({ mode: "delta", grams: -grams, reason: "cooked", at: daysAgo(2), ...more });
const buy = (grams: number, more: Partial<StockChange> = {}) =>
  change({ mode: "delta", grams, reason: "bought", at: daysAgo(1), ...more });
const voided = (row: StockChange): StockChange => ({ ...row, voidedAt: NOW });

const gramsOf = (...changes: StockChange[]) => currentStock(changes, RICE, NOW).grams;

describe("an amount", () => {
  test("is the last check and what was cooked and bought since", () => {
    const [checked, cooked, bought] = [set(500), cook(200), buy(300)];
    expect(currentStock([checked, cooked, bought], RICE, NOW)).toEqual({
      grams: 600,
      state: null,
      confirmedAt: daysAgo(1),
      doubtful: false,
    });
    expect(gramsOf(checked, voided(cooked), bought)).toBe(800);
  });

  test("does not depend on what happened before the last check", () => {
    const cooked = cook(200, { at: daysAgo(4) });
    expect(gramsOf(cooked, set(500))).toBe(500);
    expect(gramsOf(voided(cooked), set(500))).toBe(500);
  });

  test("goes back to the check before when the last one is undone", () => {
    const [first, cooked, second] = [set(500), cook(200), set(50, { at: daysAgo(1) })];
    const bought = buy(300, { at: NOW });
    expect(gramsOf(first, cooked, second, bought)).toBe(350);
    expect(gramsOf(first, cooked, voided(second), bought)).toBe(600);
    expect(currentStock([first, cooked, voided(second)], RICE, NOW).confirmedAt).toEqual(daysAgo(3));
  });

  test("without any check starts at 0 and is doubtful", () => {
    const unknown = { state: null, confirmedAt: null, doubtful: true };
    expect(currentStock([], RICE, NOW)).toEqual({ grams: 0, ...unknown });
    expect(currentStock([voided(set(500))], RICE, NOW)).toEqual({ grams: 0, ...unknown });
    expect(currentStock([buy(300), cook(100)], RICE, NOW)).toEqual({ grams: 200, ...unknown });
  });

  test("below zero shows 0 and is doubtful", () => {
    expect(currentStock([set(100), cook(200)], RICE, NOW)).toMatchObject({ grams: 0, doubtful: true });
    expect(currentStock([set(100), cook(100)], RICE, NOW)).toMatchObject({ grams: 0, doubtful: false });
  });

  test("does not fall below zero through decimals", () => {
    expect(currentStock([set(0.3), cook(0.1), cook(0.2)], RICE, NOW)).toMatchObject({ grams: 0, doubtful: false });
    expect(gramsOf(set(0.1), buy(0.2))).toBe(0.3);
  });
});

describe("the order", () => {
  test("follows the time, even if a change is recorded late", () => {
    // Monday's dinner is deducted when somebody opens the app after Tuesday's check.
    const check = set(500, { at: daysAgo(1) });
    expect(gramsOf(check, cook(200, { at: daysAgo(2) }))).toBe(500);
  });

  test("follows the sequence number at the same time, however the rows arrive", () => {
    const same = { at: daysAgo(1) };
    const rows = [set(500, { ...same, id: "z" }), cook(200, { ...same, id: "y" }), set(50, { ...same, id: "x" })];
    rows.push(buy(300, { ...same, id: "w" }));
    for (const order of permutations(rows)) expect(gramsOf(...order)).toBe(350);
    const [first, cooked, second, bought] = rows;
    for (const order of permutations([first, cooked, voided(second), bought])) expect(gramsOf(...order)).toBe(600);
  });

  test("leaves the given rows as they are", () => {
    expect(currentStock(Object.freeze([buy(300), set(500)]), RICE, NOW).grams).toBe(800);
  });
});

describe("a simply tracked food", () => {
  test("has the last state that was set", () => {
    const rows = [change({ state: "low", at: daysAgo(3) }), change({ state: "have", at: daysAgo(1) })];
    expect(currentStock(rows, MILK, NOW)).toEqual({
      grams: 0,
      state: "have",
      confirmedAt: daysAgo(1),
      doubtful: false,
    });
    expect(currentStock([rows[0], voided(rows[1])], MILK, NOW).state).toBe("low");
  });

  test("ignores amounts, and an amount ignores states", () => {
    const rows = [
      set(500, { at: daysAgo(3) }),
      change({ state: "out", at: daysAgo(2) }),
      buy(300, { at: daysAgo(1) }),
    ];
    expect(currentStock(rows, MILK, NOW)).toEqual({ grams: 0, state: "out", confirmedAt: daysAgo(2), doubtful: false });
    expect(currentStock(rows, RICE, NOW)).toEqual({
      grams: 800,
      state: null,
      confirmedAt: daysAgo(1),
      doubtful: false,
    });
    expect(currentStock([set(500)], MILK, NOW)).toEqual({ grams: 0, state: null, confirmedAt: null, doubtful: true });
    const both = change({ grams: 500, state: "low" });
    expect(currentStock([both], RICE, NOW)).toMatchObject({ grams: 500, state: null });
    expect(currentStock([both], MILK, NOW)).toMatchObject({ grams: 0, state: "low" });
  });
});

describe("doubt", () => {
  const LIMITS: Record<Section, number> = {
    gemuese_fruechte: 5, fleisch_fisch: 5, milch_eier: 5, brot: 5, vorrat: 14,
    gewuerze_oel: 60, tiefkuehl: 14, getraenke: 14, snacks: 14, sonstiges: 14,
  };

  test.each(SECTIONS)("begins exactly after the days of %s", (section) => {
    const at = daysAgo(LIMITS[section]);
    const later = new Date(at.getTime() + 1);
    for (const food of [{ section, tracking: "amount" }, { section, tracking: "simple" }] as const) {
      expect(currentStock([change({ grams: 5, state: "have", at })], food, NOW).doubtful).toBe(true);
      expect(currentStock([change({ grams: 5, state: "have", at: later })], food, NOW).doubtful).toBe(false);
    }
  });

  describe("about chicken checked on Monday", () => {
    const CHICKEN = { section: "fleisch_fisch", tracking: "amount" } as const;
    const [monday, thursday] = [new Date("2027-01-04T18:00:00Z"), new Date("2027-01-07T17:00:00Z")];
    const saturday = new Date("2027-01-09T18:00:00Z");
    const checked = set(100, { at: monday });
    const bought = buy(400, { at: thursday });

    test("is put off by a purchase on Thursday for five days", () => {
      const stock = { grams: 500, state: null, confirmedAt: thursday, doubtful: false };
      expect(currentStock([checked, bought], CHICKEN, saturday)).toEqual(stock);
      const fiveDaysLater = new Date("2027-01-12T17:00:00Z");
      expect(currentStock([checked, bought], CHICKEN, new Date(fiveDaysLater.getTime() - 1)).doubtful).toBe(false);
      expect(currentStock([checked, bought], CHICKEN, fiveDaysLater).doubtful).toBe(true);
    });

    test("is put off by a scan in the same way", () => {
      const scanned = { ...bought, reason: "scan" as const };
      const stock = { confirmedAt: thursday, doubtful: false };
      expect(currentStock([checked, scanned], CHICKEN, saturday)).toMatchObject(stock);
    });

    test("is back when the purchase is undone", () => {
      expect(currentStock([checked, voided(bought)], CHICKEN, saturday)).toEqual({
        grams: 100,
        state: null,
        confirmedAt: monday,
        doubtful: true,
      });
    });

    test.each([
      ["cooking", cook(50, { at: thursday })],
      ["a correction that adds something", { ...bought, reason: "check" as const }],
      ["a purchase of nothing", buy(0, { at: thursday })],
      ["a purchase before the check", buy(400, { at: new Date("2027-01-03T12:00:00Z") })],
    ])("is not put off by %s", (_, row) => {
      expect(currentStock([checked, row], CHICKEN, saturday)).toMatchObject({ confirmedAt: monday, doubtful: true });
    });

    test("stays after a purchase if there was too little, or never a check", () => {
      const cooked = cook(600, { at: thursday });
      expect(currentStock([checked, bought, cooked], CHICKEN, saturday)).toMatchObject({ grams: 0, doubtful: true });
      expect(currentStock([bought], CHICKEN, saturday)).toMatchObject({ confirmedAt: null, doubtful: true });
    });
  });
});

test("equals a replay of the ledger for random changes", () => {
  const random = seeded(14);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  for (let run = 0; run < 2000; run++) {
    const rows = Array.from({ length: upTo(12) }, () => {
      const grams = upTo(5000) / [1, 2, 3, 10][upTo(3)];
      // Few different times, so that many changes share one.
      const more = { at: daysAgo(upTo(3)), voidedAt: upTo(3) === 0 ? NOW : null };
      return [set, buy, cook][upTo(2)](grams, more);
    });
    const context = JSON.stringify(rows);

    let replayed = 0;
    let checked = false;
    for (let day = 3; day >= 0; day--) {
      // Rows are made in the order of their sequence numbers.
      for (const { at, mode, grams, voidedAt } of rows) {
        if (voidedAt || at.getTime() !== daysAgo(day).getTime()) continue;
        if (mode === "set") checked = true;
        replayed = (mode === "set" ? 0 : replayed) + (grams ?? 0);
      }
    }
    const stock = currentStock(rows, RICE, NOW);
    expect(Math.abs(stock.grams - Math.max(0, replayed)), context).toBeLessThan(0.001);
    expect(stock.doubtful, context).toBe(!checked || replayed < -0.0005);

    const shuffled = rows.map((row) => ({ row, at: random() })).sort((a, b) => a.at - b.at);
    expect(currentStock(shuffled.map(({ row }) => row), RICE, NOW), context).toEqual(stock);
  }
});

function permutations<T>(items: T[]): T[][] {
  if (items.length === 0) return [[]];
  return items.flatMap((item, i) => permutations(items.toSpliced(i, 1)).map((rest) => [item, ...rest]));
}
