import { describe, expect, test } from "vitest";
import { SECTIONS, type Section, type Tracking } from "@/domain/food";
import { countingOf, currentStock, isGone, saidInstead, type StockChange, type StockState, switchesOf } from "@/domain/stock";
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

describe("what the stock is made of", () => {
  const [old, checked, cooked, bought] = [buy(100, { at: daysAgo(5) }), set(500), cook(200), buy(300)];

  test("begins with the last check, in the order of time", () => {
    expect(countingOf([bought, checked, old, cooked])).toEqual([checked, cooked, bought]);
  });

  test("goes back to the beginning without a check, and leaves out what was taken back", () => {
    expect(countingOf([bought, voided(checked), old, cooked])).toEqual([old, cooked, bought]);
    expect(countingOf([])).toEqual([]);
  });
});

describe("switching the tracking", () => {
  const have = () => change({ state: "have" });

  test("is told from a check by what comes before it, also if that was taken back", () => {
    const [amount, toSimple, checked, toAmount, again, back] = [set(500), have(), have(), change({}), set(300, { at: NOW }), have()];
    const rows = [amount, toSimple, checked, toAmount, again, back];
    expect([...switchesOf(rows.toReversed())]).toEqual([toSimple, toAmount, back]);
    expect([...switchesOf([voided(amount), toSimple, checked])]).toHaveLength(1);
  });

  test("is neither a purchase nor a first check, nor a check after a meal of earlier days", () => {
    expect(switchesOf([have(), change({ state: "have", reason: "bought" }), cook(200, { at: daysAgo(-1) })]).size).toBe(0);
    expect(switchesOf([change({}), cook(200), have()]).size).toBe(1);
  });
});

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
    expect(currentStock([set(100), cook(100.01)], RICE, NOW)).toMatchObject({ grams: 0, doubtful: true });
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
    const [first, cooked] = [set(500, { ...same, id: "z" }), cook(200, { ...same, id: "y" })];
    const [second, bought] = [set(50, { ...same, id: "x" }), buy(300, { ...same, id: "w" })];
    for (const order of permutations([first, cooked, second, bought])) expect(gramsOf(...order)).toBe(350);
    for (const order of permutations([first, cooked, voided(second), bought])) expect(gramsOf(...order)).toBe(600);
  });

  test("leaves the given rows as they are", () => {
    expect(currentStock(Object.freeze([buy(300), set(500)]), RICE, NOW).grams).toBe(800);
  });
});

describe("a simply tracked food", () => {
  test("has the last state that was set", () => {
    const [low, have] = [change({ state: "low", at: daysAgo(3) }), change({ state: "have", at: daysAgo(1) })];
    expect(currentStock([low, have], MILK, NOW)).toEqual({
      grams: 0,
      state: "have",
      confirmedAt: daysAgo(1),
      doubtful: false,
    });
    expect(currentStock([low, voided(have)], MILK, NOW).state).toBe("low");
  });

  test("is not moved by amounts, and an amount not by states", () => {
    const rows = [change({ state: "out", at: daysAgo(3) }), buy(300, { at: daysAgo(1) })];
    const stock = { grams: 0, state: "out", confirmedAt: daysAgo(3), doubtful: false };
    expect(currentStock(rows, MILK, NOW)).toEqual(stock);
  });
});

describe("a food that is tracked another way than before", () => {
  const UNKNOWN = { grams: 0, state: null, confirmedAt: null, doubtful: true };
  const weighed = set(500, { at: daysAgo(3) });
  const said = change({ state: "have", at: daysAgo(2) });

  test("starts as unknown, in both directions", () => {
    expect(currentStock([weighed], MILK, NOW)).toEqual(UNKNOWN);
    expect(currentStock([said], RICE, NOW)).toEqual(UNKNOWN);
  });

  test("is unknown again when it is switched back, as what happened in between is not in the ledger", () => {
    expect(currentStock([weighed, said], RICE, NOW)).toEqual(UNKNOWN);
    const rows = [weighed, cook(100, { at: daysAgo(3) }), said, buy(300)];
    expect(currentStock(rows, RICE, NOW)).toEqual({ ...UNKNOWN, grams: 300 });
    expect(currentStock([said, set(500, { at: daysAgo(1) })], MILK, NOW)).toEqual(UNKNOWN);
  });

  test("stays unknown if the switch itself is in the ledger without any content", () => {
    const switched = change({ grams: null, state: null, at: daysAgo(1) });
    expect(currentStock([weighed, switched], RICE, NOW)).toEqual(UNKNOWN);
    expect(currentStock([said, cook(500, { at: daysAgo(2) }), switched], MILK, NOW)).toEqual(UNKNOWN);
    expect(currentStock([weighed, switched, buy(300)], RICE, NOW)).toEqual({ ...UNKNOWN, grams: 300 });
  });

  test("counts from the first check after that", () => {
    const again = set(200, { at: daysAgo(1) });
    expect(currentStock([weighed, said, again], RICE, NOW)).toMatchObject({ grams: 200, doubtful: false });
    expect(currentStock([weighed, voided(said)], RICE, NOW)).toMatchObject({ grams: 500, doubtful: false });
  });
});

describe("doubt", () => {
  const LIMITS: Record<Section, number> = {
    gemuese_fruechte: 5, fleisch_fisch: 5, milch_eier: 5, brot: 5, vorrat: 14,
    gewuerze_oel: 60, tiefkuehl: 14, getraenke: 14, snacks: 14, sonstiges: 14,
  };

  const TRACKED = ["amount", "simple"] as const;

  test.each(SECTIONS)("begins exactly after the days of %s, and after a purchase not before 8 days", (section) => {
    const doubtful = (days: number, { reason, tracking }: { reason: StockChange["reason"]; tracking: Tracking }) => {
      const value = tracking === "amount" ? { grams: 5 } : { state: "have" as const };
      const at = daysAgo(days);
      const since = (time: number) =>
        currentStock([change({ ...value, reason, at: new Date(time) })], { section, tracking }, NOW).doubtful;
      return [since(at.getTime() + 1), since(at.getTime())];
    };
    for (const tracking of TRACKED) {
      expect(doubtful(LIMITS[section], { reason: "check", tracking })).toEqual([false, true]);
      for (const reason of ["bought", "scan"] as const) {
        expect(doubtful(Math.max(8, LIMITS[section]), { reason, tracking })).toEqual([false, true]);
      }
    }
  });

  describe("about chicken checked on Monday", () => {
    const CHICKEN = { section: "fleisch_fisch", tracking: "amount" } as const;
    const january = (day: number) => new Date(Date.UTC(2027, 0, day, 18));
    const [monday, thursday, saturday] = [january(4), january(7), january(9)];
    const checked = set(100, { at: monday });
    const bought = buy(400, { at: thursday });
    const onDay = (day: number, ...changes: StockChange[]) => currentStock(changes, CHICKEN, january(day));

    test("is put off by a purchase on Thursday for eight days", () => {
      const stock = { grams: 500, state: null, confirmedAt: thursday, doubtful: false };
      expect(onDay(9, checked, bought)).toEqual(stock);
      expect(onDay(14, checked, bought)).toEqual(stock);
      expect(onDay(15, checked, bought)).toEqual({ ...stock, doubtful: true });
    });

    test("is put off by a scan in the same way", () => {
      const scanned = { ...bought, reason: "scan" as const };
      expect(onDay(14, checked, scanned)).toMatchObject({ confirmedAt: thursday, doubtful: false });
    });

    test("is put off by every purchase in time, one after the other", () => {
      // The third is in time only because of the second.
      const [second, third] = [buy(1, { at: january(14) }), buy(1, { at: january(21) })];
      expect(onDay(28, checked, bought, second, third)).toMatchObject({ confirmedAt: january(21), doubtful: false });
      const undone = onDay(28, checked, bought, voided(second), third);
      expect(undone).toMatchObject({ confirmedAt: thursday, doubtful: true });
    });

    test("is not put off by a purchase that comes too late", () => {
      expect(onDay(9, checked, buy(1, { at: january(9) }))).toMatchObject({ confirmedAt: monday, doubtful: true });
      expect(onDay(9, checked, buy(1, { at: new Date(january(9).getTime() - 1) })).doubtful).toBe(false);
    });

    test("is not put off by a purchase when more was used than there was", () => {
      const cooked = cook(300, { at: january(5) });
      const rows = [checked, cooked, buy(500, { at: january(6) })];
      expect(onDay(7, ...rows)).toEqual({ grams: 300, state: null, confirmedAt: monday, doubtful: false });
      expect(onDay(9, ...rows).doubtful).toBe(true);
    });

    test("is not brought forward by a check after the purchase", () => {
      const [looked, purchase] = [set(350, { at: january(8) }), { ...bought, reason: "scan" as const }];
      const stock = { grams: 350, state: null, confirmedAt: january(8), doubtful: false };
      expect(onDay(14, checked, purchase, looked)).toEqual(stock);
      expect(onDay(15, checked, purchase, looked)).toEqual({ ...stock, doubtful: true });
      expect(onDay(13, checked, voided(purchase), looked)).toEqual({ ...stock, doubtful: true });
      // A later check counts for itself, and a purchase on old stock has no trust to pass on.
      expect(onDay(16, checked, bought, set(350, { at: january(12) })).doubtful).toBe(false);
      expect(onDay(16, checked, buy(400, { at: january(10) }), set(350, { at: january(11) })).doubtful).toBe(true);
    });

    test("is not brought forward by a check after a purchase that set the stock", () => {
      const ticked = set(400, { at: thursday, reason: "bought" });
      expect(onDay(14, ticked, set(350, { at: january(8) })).doubtful).toBe(false);
      expect(onDay(13, voided(ticked), set(350, { at: january(8) })).doubtful).toBe(true);
    });

    test("is back when the purchase is undone", () => {
      const stock = { grams: 100, state: null, confirmedAt: monday, doubtful: true };
      expect(onDay(9, checked, voided(bought))).toEqual(stock);
    });

    test("is back when the tick that set the stock is undone, although a scan followed", () => {
      const ticked = set(400, { at: thursday, reason: "bought" });
      const scanned = buy(500, { at: saturday, reason: "scan" });
      expect(onDay(10, ticked, scanned)).toMatchObject({ grams: 900, confirmedAt: saturday, doubtful: false });
      expect(onDay(10, voided(ticked), scanned)).toMatchObject({ grams: 500, confirmedAt: null, doubtful: true });
      expect(onDay(10, checked, voided(ticked), scanned)).toMatchObject({ confirmedAt: monday, doubtful: true });
    });

    test.each([
      ["cooking", cook(50, { at: thursday })],
      ["a correction that adds something", { ...bought, reason: "check" as const }],
      ["a purchase of nothing", buy(0, { at: thursday })],
      ["a purchase before the check", buy(400, { at: january(3) })],
    ])("is not put off by %s", (_, row) => {
      expect(onDay(9, checked, row)).toMatchObject({ confirmedAt: monday, doubtful: true });
    });

    test("stays after a purchase if there was too little, or never a check", () => {
      expect(onDay(9, checked, bought, cook(600, { at: thursday }))).toMatchObject({ grams: 0, doubtful: true });
      expect(onDay(9, bought)).toMatchObject({ confirmedAt: null, doubtful: true });
    });
  });
});

describe("for a list, stock", () => {
  const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);
  const isDoubtful = (row: StockChange, neededAt: Date | null, madeAt = NOW) =>
    currentStock([row], RICE, NOW, { neededAt, usedAt: null, madeAt }).doubtful;

  test("is in doubt if it will be at the first meal", () => {
    // Rice is trusted for two weeks.
    const looked = set(500, { at: daysAgo(10) });
    expect([3.9, 4, 10].map((days) => isDoubtful(looked, inDays(days)))).toEqual([false, true, true]);
    expect(isDoubtful(looked, null)).toBe(false);
    expect(currentStock([looked], RICE, NOW, { neededAt: inDays(10), usedAt: null, madeAt: NOW })).toEqual({ ...currentStock([looked], RICE, NOW), doubtful: true });
  });

  test("is left alone if somebody has looked for this list, until its time is up", () => {
    const looked = set(500, { at: daysAgo(10) });
    expect(isDoubtful(looked, inDays(20), daysAgo(10))).toBe(false);
    expect(isDoubtful(looked, inDays(20), daysAgo(9.5))).toBe(false);
    expect(isDoubtful(looked, inDays(20), daysAgo(9.4))).toBe(true);
    expect(isDoubtful(set(500, { at: daysAgo(14) }), inDays(1), daysAgo(14))).toBe(true);
  });

  test("without an amount is in doubt once a meal has used it, unless somebody has looked since or for this list", () => {
    const [looked, neededAt] = [change({ state: "have", at: daysAgo(3) }), inDays(1)];
    const doubtful = (usedAt: Date | null, { row = looked, madeAt = NOW, food = { section: "vorrat", tracking: "simple" } as { section: Section; tracking: Tracking } } = {}) =>
      currentStock([row], food, NOW, { neededAt, usedAt, madeAt }).doubtful;
    expect([null, daysAgo(4), daysAgo(3), daysAgo(2)].map((at) => doubtful(at))).toEqual([false, false, false, true]);
    expect(doubtful(daysAgo(2), { madeAt: daysAgo(3) })).toBe(false);
    expect(doubtful(daysAgo(2), { row: { ...looked, state: "out" } })).toBe(false);
    expect(doubtful(daysAgo(2), { food: { section: "gewuerze_oel", tracking: "simple" } })).toBe(false);
    expect(currentStock([set(500)], RICE, NOW, { neededAt, usedAt: daysAgo(2), madeAt: NOW }).doubtful).toBe(false);
  });

  test("that is gone stays gone, whenever it is needed", () => {
    expect(isDoubtful(set(0, { at: daysAgo(10) }), inDays(20))).toBe(false);
  });
});

test("a food is gone if somebody says so, or if less than a gram of it is left", () => {
  const gone = (grams: number, state: StockState | null = null) => isGone({ grams, state });
  expect([gone(0), gone(0.9), gone(1), gone(500)]).toEqual([true, true, false, false]);
  expect([gone(0, "out"), gone(0, "low"), gone(0, "have")]).toEqual([true, false, false]);
});

describe("a food that is known to be gone", () => {
  const LONG_AGO = { at: daysAgo(300) };
  const BREAD = { section: "brot", tracking: "amount" } as const;

  test("is not doubted with time", () => {
    const gone = { grams: 0, state: null, confirmedAt: daysAgo(300), doubtful: false };
    expect(currentStock([set(0, LONG_AGO)], BREAD, NOW)).toEqual(gone);
    expect(currentStock([set(500, LONG_AGO), cook(500, LONG_AGO)], BREAD, NOW)).toEqual(gone);
    expect(currentStock([set(0.9, LONG_AGO)], BREAD, NOW).doubtful).toBe(false);
    expect(currentStock([set(1, LONG_AGO)], BREAD, NOW).doubtful).toBe(true);
    expect(currentStock([change({ state: "out", ...LONG_AGO })], MILK, NOW)).toMatchObject({ doubtful: false });
    expect(currentStock([change({ state: "low", ...LONG_AGO })], MILK, NOW)).toMatchObject({ doubtful: true });
  });

  test("is doubted if more was used than there was, or if nobody ever checked", () => {
    expect(currentStock([set(100, LONG_AGO), cook(101, LONG_AGO)], BREAD, NOW).doubtful).toBe(true);
    expect(currentStock([buy(500), cook(500, { at: NOW })], BREAD, NOW)).toMatchObject({ grams: 0, doubtful: true });
  });

  test("is trusted again as soon as it is bought", () => {
    const stock = { grams: 300, state: null, confirmedAt: daysAgo(1), doubtful: false };
    expect(currentStock([set(0, LONG_AGO), buy(300)], BREAD, NOW)).toEqual(stock);
    const corrected = buy(300, { reason: "check" });
    expect(currentStock([set(0, LONG_AGO), corrected], BREAD, NOW).doubtful).toBe(true);
  });
});

/** The rows after one of them says something else, or nothing. */
function instead(changed: StockChange, grams: number | null, rows: StockChange[], booked: [StockChange, number][]) {
  const anew = saidInstead(rows, changed, grams, new Map(booked.map(([{ id }, amount]) => [id, amount])), RICE);
  const byId = new Map(anew.map(({ id, ...says }) => [id, says]));
  const after = rows.map((row) => (row !== changed ? { ...row, ...byId.get(row.id) } : grams === null ? voided(row) : { ...row, grams }));
  return { anew, after };
}
const stockOf = (rows: StockChange[]) => {
  const { grams, doubtful } = currentStock(rows, RICE, NOW);
  return doubtful ? `${grams}?` : grams;
};

describe("what items of the list have booked after a change that is taken back", () => {
  /** What the items say then, and what is there. Every item is given with the amount that it has booked. */
  function without(taken: StockChange, rows: StockChange[], booked: [StockChange, number][]) {
    const { anew, after } = instead(taken, null, rows, booked);
    return { said: anew.map(({ grams }) => grams), stock: stockOf(after) };
  }
  const [at3, at2, at1] = [{ at: daysAgo(3) }, { at: daysAgo(2) }, { at: daysAgo(1) }];
  const bought = (grams: number, more: Partial<StockChange>) => set(grams, { reason: "bought", ...more });

  test("a find counted it in", () => {
    const [first, found] = [bought(300, at3), set(500, at1)];
    const items: [StockChange, number][] = [[first, 300], [found, 200]];
    expect(without(first, [first, found], items)).toEqual({ said: [200], stock: 200 });
    // The last one leaves the others alone.
    expect(without(found, [first, found], items)).toEqual({ said: [], stock: 300 });
  });

  test("a find that counted another one in, too", () => {
    const [first, second, third] = [bought(300, at3), set(500, at2), set(600, at1)];
    const rows = [first, second, third];
    expect(without(first, rows, [[first, 300], [second, 200], [third, 100]])).toEqual({ said: [200, 300], stock: 300 });
    expect(without(second, rows, [[first, 300], [second, 200], [third, 100]])).toEqual({ said: [400], stock: 400 });
  });

  test("a find after some of it was used counted only the rest in", () => {
    const [first, found] = [bought(300, at3), set(500, at1)];
    expect(without(first, [first, cook(200), found], [[first, 300], [found, 400]])).toEqual({ said: [400], stock: 400 });
    expect(without(first, [first, cook(400), found], [[first, 300], [found, 500]])).toEqual({ said: [], stock: 500 });
  });

  test("a find beside what was there before", () => {
    const [before, first, found] = [set(100), buy(300, at2), set(600, at1)];
    expect(without(first, [before, first, found], [[first, 300], [found, 200]])).toEqual({ said: [300], stock: 300 });
    // A check that was a mistake has said how much there was, more or less than before.
    const [known, wrong] = [set(100), set(900, at2)];
    const later = set(1000, at1);
    expect(without(wrong, [known, wrong, later], [[later, 100]])).toEqual({ said: [200], stock: 200 });
    const [low, last] = [set(20, at2), set(120, at1)];
    expect(without(low, [known, low, last], [[last, 100]])).toEqual({ said: [200], stock: 200 });
  });

  test("a purchase is sure by itself, if nothing else was", () => {
    const [first, second] = [bought(300, at3), buy(200)];
    expect(without(first, [first, second], [[first, 300], [second, 200]])).toEqual({ said: [200], stock: 200 });
    // Also one that belongs to no item.
    expect(without(first, [first, second], [[first, 300]])).toEqual({ said: [200], stock: 200 });
    expect(without(first, [first, cook(100), second, buy(50, { at: NOW, reason: "scan" })], [[first, 300]])).toEqual({ said: [200], stock: 250 });
    const known = set(1000, at3);
    const extra = buy(300, at2);
    expect(without(extra, [known, extra, second], [[extra, 300], [second, 200]])).toEqual({ said: [], stock: 1200 });
  });

  test("nothing after somebody has looked, or before the change", () => {
    const [first, looked, found] = [bought(300, at3), set(450, at2), set(500, at1)];
    expect(without(first, [first, looked, found], [[first, 300], [found, 50]])).toEqual({ said: [], stock: 500 });
    expect(without(found, [first, looked, found], [[first, 300], [found, 50]])).toEqual({ said: [], stock: 450 });
  });

  test("nothing of a simply tracked food", () => {
    const [first, second] = [change({ state: "have", reason: "bought", ...at3 }), change({ state: "have", ...at1 })];
    expect(saidInstead([first, second], first, null, new Map(), MILK)).toEqual([]);
  });

  test("a find that came after another purchase and a meal loses only what was left of it", () => {
    const [first, second, found] = [bought(300, at3), buy(400, at1), set(600, { at: NOW })];
    const rows = [first, cook(200), second, found];
    expect(without(first, rows, [[first, 300], [second, 400], [found, 100]])).toEqual({ said: [400, 500], stock: 500 });
  });
});

describe("what later changes say after a purchase that was another amount", () => {
  const [at3, at2, at1] = [{ at: daysAgo(3) }, { at: daysAgo(2) }, { at: daysAgo(1) }];

  test("a find stays that says the whole amount, as the list was for days on which the rest would be in doubt", () => {
    const [first, found] = [set(300, { ...at3, reason: "bought" }), set(400, at1)];
    expect(instead(first, 900, [first, found], [[first, 300], [found, 400]]).anew).toEqual([]);
  });

  test("a find goes up and down with it", () => {
    const [known, first, found] = [set(100, at3), buy(300, at2), set(600, at1)];
    const rows = [known, first, found];
    const items: [StockChange, number][] = [[first, 300], [found, 200]];
    expect(stockOf(instead(first, 500, rows, items).after)).toBe(800);
    expect(stockOf(instead(first, 50, rows, items).after)).toBe(350);
  });

  test("what somebody has looked at stays", () => {
    const [first, looked] = [set(300, { ...at3, reason: "bought" }), set(450, at2)];
    expect(instead(first, 500, [first, looked, buy(100, at1)], [[first, 300]]).anew).toEqual([]);
  });

  test("a purchase beside what is certain now adds to it, and is all there is if that is doubtful again", () => {
    const [first, second] = [set(300, { ...at3, reason: "bought" }), set(200, { ...at1, reason: "bought" })];
    const rows = [first, cook(400, at2), second];
    const more = instead(first, 500, rows, [[first, 300], [second, 200]]);
    expect(more.anew).toEqual([{ id: second.id, mode: "delta", grams: 200 }]);
    expect(stockOf(more.after)).toBe(300);
    const back = instead(more.after[0]!, 300, more.after, [[first, 500], [second, 200]]);
    expect(back.after).toEqual(rows);
  });

  test("everything is as before if it is that amount again", () => {
    const random = seeded(181);
    const upTo = (n: number) => Math.floor(random() * (n + 1));
    let changed = 0;
    for (let run = 0; run < 2000; run++) {
      const rows: StockChange[] = [];
      const booked: [StockChange, number][] = [];
      // As the app writes them: beside doubtful stock, what is bought or found is all there is.
      for (let i = 0; i <= 1 + upTo(5); i++) {
        const more = { at: daysAgo(8 - i) };
        const grams = 1 + upTo(500);
        const before = currentStock(rows, RICE, more.at);
        const known = before.doubtful ? 0 : before.grams;
        const row = [
          () => (before.doubtful ? set : buy)(grams, { ...more, reason: "bought" }),
          () => (before.doubtful ? set : buy)(grams, { ...more, reason: "scan" }),
          () => set(known + grams, more),
          () => cook(grams, more),
        ][i === 0 ? 0 : upTo(3)]!();
        rows.push(row);
        if (row.reason === "bought" || row.reason === "check") booked.push([row, grams]);
      }
      const first = rows[0]!;
      const other = instead(first, 1 + upTo(900), rows, booked);
      changed += other.anew.length;
      const back = instead(other.after[0]!, first.grams, other.after, booked);
      expect(back.after, JSON.stringify(rows)).toEqual(rows);
    }
    expect(changed).toBeGreaterThan(500);
  });
});

test("equals a replay of the ledger for random changes", () => {
  const random = seeded(14);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  for (let run = 0; run < 2000; run++) {
    const rows = Array.from({ length: upTo(12) }, () => {
      const grams = upTo(5000) / [1, 2, 3, 10][upTo(3)]!;
      // Few different times, so that many changes share one.
      const more = { at: daysAgo(upTo(3)), voidedAt: upTo(3) === 0 ? NOW : null };
      return [set, buy, cook][upTo(2)]!(grams, more);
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
