import { describe, expect, test } from "vitest";
import { keepLeftovers } from "@/domain/meal";
import { apportion, fitsRounded, keepServings, leftoverAvailable, personTotal, suggestShares, validateShares, WHOLE } from "@/domain/portions";
import { seeded } from "./seeded";

type Input = Parameters<typeof suggestShares>[0];

const eater = (personId: string, kcalGoal: number | null = null) => ({ personId, kcalGoal });
const meal = (eaters: Input["eaters"], servingsToCook = eaters.length, guests = 0) =>
  suggestShares({ eaters, guests, servingsToCook });

describe("suggestShares", () => {
  test("shares a dish by calorie goals", () => {
    expect(meal([eater("a", 2600), eater("b", 1900)])).toEqual({
      shares: { a: 5778, b: 4222 },
      guestShare: 0,
      leftoverShare: 0,
    });
  });

  test("gives a person without a goal the average of the known goals", () => {
    expect(meal([eater("a", 2000), eater("b")]).shares).toEqual({ a: 5000, b: 5000 });
    expect(meal([eater("a", 2600), eater("b", 1900), eater("c")]).shares).toEqual({ a: 3852, b: 2815, c: 3333 });
  });

  test("splits equally without any goal", () => {
    expect(meal([eater("a"), eater("b")]).shares).toEqual({ a: 5000, b: 5000 });
  });

  test("treats a goal of 0 like no goal", () => {
    expect(meal([eater("a", 0), eater("b", 1900)]).shares).toEqual({ a: 5000, b: 5000 });
    expect(meal([eater("a", 0), eater("b", 0)]).shares).toEqual({ a: 5000, b: 5000 });
  });

  test("gives a spare point to the first person by ID, in any order", () => {
    const expected = { a: 3334, b: 3333, c: 3333 };
    expect(meal([eater("a"), eater("b"), eater("c")]).shares).toEqual(expected);
    expect(meal([eater("c"), eater("b"), eater("a")]).shares).toEqual(expected);
  });

  test("gives a spare point to an eater before the guests and the leftovers", () => {
    expect(meal([eater("a")], 3, 1)).toEqual({ shares: { a: 3334 }, guestShare: 3333, leftoverShare: 3333 });
  });

  test("keeps what is cooked beyond one serving per person as leftovers", () => {
    expect(meal([eater("a"), eater("b")], 4)).toEqual({
      shares: { a: 2500, b: 2500 },
      guestShare: 0,
      leftoverShare: 5000,
    });
    expect(meal([eater("a"), eater("b")], 2.5).leftoverShare).toBe(2000);
  });

  test("gives whole shares for servings with decimals", () => {
    expect(meal([eater("a")], 3.3)).toEqual({ shares: { a: 3030 }, guestShare: 0, leftoverShare: 6970 });
  });

  test.each([1, 0.5, 0])("shares the whole dish when %s servings are cooked for two", (servings) => {
    expect(meal([eater("a"), eater("b")], servings)).toEqual({
      shares: { a: 5000, b: 5000 },
      guestShare: 0,
      leftoverShare: 0,
    });
  });

  test("counts each guest with the average goal", () => {
    const eaters = [eater("a", 2600), eater("b", 1900)];
    expect(meal(eaters, 3, 1)).toEqual({ shares: { a: 3852, b: 2815 }, guestShare: 3333, leftoverShare: 0 });
    expect(meal(eaters, 4, 2).guestShare).toBe(5000);
  });

  test("serves guests without any eater", () => {
    expect(meal([], 4, 2)).toEqual({ shares: {}, guestShare: 5000, leftoverShare: 5000 });
  });

  test.each([0, 4])("leaves all %s servings over when nobody eats", (servings) => {
    expect(meal([], servings)).toEqual({ shares: {}, guestShare: 0, leftoverShare: 10_000 });
  });

  test("still adds up with more eaters than basis points", () => {
    const result = meal(Array.from({ length: 10_001 }, (_, i) => eater(String(i).padStart(5, "0"))));
    const shares = Object.values(result.shares);
    expect(shares.filter((share) => share === 1)).toHaveLength(10_000);
    expect(validateShares({ ...result, shares })).toBe(true);
  });

  test("refuses the same person twice", () => {
    expect(() => meal([eater("a", 2000), eater("a", 1800)])).toThrow("only once");
  });

  test("holds its rules for random meals", () => {
    const random = seeded(11);
    const upTo = (n: number) => Math.floor(random() * (n + 1));
    for (let run = 0; run < 2000; run++) {
      // Few distinct goals, so that equal ones meet often.
      const goals = [null, 0, 1900, 2600, 1200 + upTo(2500)];
      const eaters = Array.from({ length: upTo(12) }, (_, i) => eater(`p${i}`, goals[upTo(goals.length - 1)]));
      // Halves, tenths and hundredths: not all of them have an exact binary form.
      const step = [2, 10, 100][upTo(2)]!;
      const input = { eaters, guests: upTo(4), servingsToCook: upTo(20 * step) / step };
      const result = suggestShares(input);
      const context = JSON.stringify(input);

      expect(validateShares({ ...result, shares: Object.values(result.shares) }), context).toBe(true);
      for (const goal of goals) {
        const same = eaters.filter(({ kcalGoal }) => (kcalGoal || null) === (goal || null));
        const shares = same.map(({ personId }) => result.shares[personId]!);
        if (shares.length) expect(Math.max(...shares) - Math.min(...shares), context).toBeLessThanOrEqual(1);
      }
      for (const higher of eaters) {
        for (const lower of eaters) {
          if (!lower.kcalGoal || (higher.kcalGoal ?? 0) <= lower.kcalGoal) continue;
          expect(result.shares[higher.personId], context).toBeGreaterThanOrEqual(result.shares[lower.personId]!);
        }
      }
      const people = eaters.length + input.guests;
      const { servingsToCook } = input;
      const over = people === 0 ? 1 : Math.max(0, servingsToCook - people) / (servingsToCook || 1);
      expect(Math.abs(result.leftoverShare - over * 10_000), context).toBeLessThanOrEqual(1);
      const shuffled = eaters.map((e) => ({ e, at: random() })).sort((a, b) => a.at - b.at);
      expect(suggestShares({ ...input, eaters: shuffled.map(({ e }) => e) }), context).toEqual(result);
    }
  });
});

describe("validateShares", () => {
  test("accepts whole, non-negative parts that total 10,000", () => {
    expect(validateShares({ shares: [5000, 3000], guestShare: 1500, leftoverShare: 500 })).toBe(true);
    expect(validateShares({ shares: [], guestShare: 0, leftoverShare: 10_000 })).toBe(true);
  });

  test.each([
    ["too little", [5000, 4999], 0, 0],
    ["too much", [5000, 5000], 1, 0],
    ["a negative share", [11_000, -1000], 0, 0],
    ["a negative guest share", [11_000], -1000, 0],
    ["a negative leftover share", [11_000], 0, -1000],
    ["a fraction", [5000.5, 4999.5], 0, 0],
  ])("refuses %s", (_, shares, guestShare, leftoverShare) => {
    expect(validateShares({ shares, guestShare, leftoverShare })).toBe(false);
  });
});

describe("personTotal", () => {
  const dish = { macros: { kcal: 1485, protein: 120, fat: 40, carbs: 150 }, missing: 2 };

  test.each([
    [6000, 891, 72],
    [4000, 594, 48],
  ])("takes %s basis points of the dish and keeps the missing count", (share, kcal, protein) => {
    const total = personTotal(dish, 2, 2, share);
    expect(total.macros.kcal).toBeCloseTo(kcal);
    expect(total.macros.protein).toBeCloseTo(protein);
    expect(total.missing).toBe(2);
  });

  test("scales the recipe to the servings that are cooked", () => {
    expect(personTotal(dish, 4, 2, 10_000).macros.kcal).toBeCloseTo(742.5);
    expect(personTotal(dish, 2, 0, 10_000).macros.kcal).toBe(0);
  });
});

describe("leftoverAvailable", () => {
  test("is what the dish left over, minus what was taken", () => {
    expect(leftoverAvailable(5000, [])).toBe(5000);
    expect(leftoverAvailable(5000, [2000, 1000])).toBe(2000);
  });

  test("never drops below 0", () => {
    expect(leftoverAvailable(2000, [3000])).toBe(0);
  });
});

describe("the same servings of another amount", () => {
  const ROUNDS = [[5, 10, 7, 5], [4, 6, 9, 3.5, 4], [8, 20, 13, 8], [2.5, 12, 3, 2.5]];
  const cookThrough = (shares: number[], amounts: number[]) =>
    amounts.slice(1).reduce((before, amount, i) => keepServings(before, amounts[i]!, amount), shares);
  const again = (shares: number[], amounts: number[], times: number) =>
    Array.from({ length: times }).reduce<number[]>((before) => cookThrough(before, amounts), shares);
  const sum = (shares: number[]) => shares.reduce((total, share) => total + share, 0);

  test("are fewer points of more, and more points of less, even more than there is", () => {
    expect(keepServings([2000], 5, 10)).toEqual([1000]);
    expect(keepServings([2000, 1000], 5, 7)).toEqual([1429, 714]);
    expect(keepServings([4000], 5, 1)).toEqual([20_000]);
    expect(keepServings([], 5, 7)).toEqual([]);
    expect(keepServings([0], 5, 7)).toEqual([0]);
  });

  test("lose and gain nothing in quarters and tenths of a serving, however often it changes", () => {
    for (const amounts of ROUNDS) {
      for (const step of [0.25, 0.1]) {
        for (let servings = step; servings <= amounts[0]!; servings += step) {
          const share = Math.round((servings / amounts[0]!) * WHOLE);
          expect(again([share], amounts, 50), `${servings} of ${amounts}`).toEqual([share]);
        }
      }
    }
  });

  test("stay within some points for every other share, and for several people at once", () => {
    const random = seeded(7);
    for (let run = 0; run < 500; run++) {
      const amounts = ROUNDS[run % ROUNDS.length]!;
      const shares = Array.from({ length: 1 + (run % 4) }, () => 1 + Math.floor(random() * 2000));
      const later = again(shares, amounts, 20);
      // One point of the largest amount stands for several of the first one.
      const point = Math.max(...amounts) / amounts[0]!;
      expect(Math.abs(sum(later) - sum(shares))).toBeLessThanOrEqual(2 * point + 1);
      for (const [i, share] of later.entries()) expect(Math.abs(share - shares[i]!)).toBeLessThanOrEqual(5 * point);
    }
  });
});

describe("planned leftovers fit, but for rounding,", () => {
  /** Servings of everybody at the table and of every planned leftover. */
  type Cooked = { servings: number; table: number[] };
  type Round = (servings: number[], cooked: number) => number[];

  const total = (numbers: number[]) => numbers.reduce((sum, n) => sum + n, 0);
  // In sixtieths, so that quarters, tenths and thirds are whole numbers.
  const together: Round = (servings, cooked) =>
    apportion([...servings, cooked - total(servings)].map((part) => Math.round(part * 60)), Math.round(cooked * 60)).slice(0, -1);
  const oneByOne: Round = (servings, cooked) => servings.map((part) => Math.round((part / cooked) * WHOLE));

  /** Changes how much is cooked, as the server does. Undefined if the leftovers were too many before. */
  function change(before: Cooked, now: Cooked, round: Round, plan: (leftoverShare: number) => number[]) {
    const [was, is] = [before, now].map(({ servings, table }) => {
      const shares = round(table, servings);
      return { shares: Object.fromEntries(shares.entries()), guestShare: 0, leftoverShare: WHOLE - total(shares) };
    });
    const planned = plan(was!.leftoverShare);
    if (total(planned) > was!.leftoverShare) return undefined;
    const taken = total(keepServings(planned, before.servings, now.servings));
    const fits = fitsRounded(
      { points: total(planned), portions: planned.length, servings: before.servings },
      { points: is!.leftoverShare, portions: now.table.length, servings: now.servings },
    );
    const { shares, leftoverShare } = keepLeftovers(is!, taken);
    return { lacking: taken - is!.leftoverShare, fits, whole: total(Object.values(shares)) + leftoverShare };
  }

  test("for two people in quarter servings who have planned everything that is left over", () => {
    const quarters = (from: number, to: number) => Array.from({ length: Math.max(0, (to - from) * 4 + 1) }, (_, i) => from + i / 4);
    const short: number[] = [];
    for (const from of quarters(1, 8)) for (const eaten of quarters(0.5, Math.min(3, from - 0.25))) {
      const leftover = from - eaten;
      for (const to of quarters(leftover + 0.5, Math.min(8, leftover + 3))) {
        for (const anna of quarters(0.25, to - leftover - 0.25)) {
          const table = [anna, to - leftover - anna];
          const found = change({ servings: from, table: [0.25, eaten - 0.25] }, { servings: to, table }, together, (all) => [all])!;
          expect(found, `${from} to ${to}, ${table}`).toMatchObject({ fits: true, whole: WHOLE });
          if (found.lacking > 0) short.push(found.lacking);
        }
      }
    }
    expect(short.length).toBeGreaterThan(500);
    expect(Math.max(...short)).toBe(1);
  });

  test.each([["together", together], ["one by one", oneByOne]] as const)("for more people and several leftovers, with shares rounded %s", (_how, round) => {
    const random = seeded(11);
    const upTo = (most: number) => 1 + Math.floor(random() * most);
    let largest = 0;
    for (let run = 0; run < 30_000; run++) {
      // Thirds of a serving are the worst: they are no hundredths.
      const step = [1 / 4, 1 / 10, 1 / 3][run % 3]!;
      const parts = (count: number) => Array.from({ length: count }, () => upTo(6) * step);
      const [table, leftovers] = [parts(upTo(6)), parts(upTo(4))];
      const least = Math.ceil(total([...table, ...leftovers]) * 4 - 1e-9) / 4;
      const before = least + upTo(40) / 4;
      const found = change({ servings: before, table }, { servings: least, table }, round, () => oneByOne(leftovers, before));
      if (!found) continue;
      expect(found, `${table} and ${leftovers} of ${least}`).toMatchObject({ fits: true, whole: WHOLE });
      largest = Math.max(largest, found.lacking);
    }
    expect(largest).toBeGreaterThan(1);
  });

  const fits = (planned: number[], from: number, left: number, to: number, portions = 2) =>
    fitsRounded({ points: planned[0]!, portions: planned.length, servings: from }, { points: left, portions, servings: to });

  test("and not if more than that is lacking", () => {
    expect(fits([4000], 4, 3999, 4)).toBe(true);
    expect(fits([4000], 4, 3998, 4)).toBe(false);
    expect(fits([5000], 4, 6666, 3)).toBe(true);
    expect(fits([5000], 4, 6664, 3)).toBe(false);
    // A point of 8 servings is four of 2 servings.
    expect(fits([2001], 8, 8000, 2)).toBe(true);
    expect(fits([2002], 8, 8000, 2)).toBe(false);
    // Half a serving each of 3.5 for five people is 1429 points each, and 2855 are left instead of 2857.
    expect(fits([2500], 4, 2855, 3.5, 5)).toBe(true);
    expect(fits([2500], 4, 2853, 3.5, 5)).toBe(false);
    // Nothing is more than the whole dish.
    expect(fits([5001], 4, WHOLE, 2)).toBe(false);
  });
});
