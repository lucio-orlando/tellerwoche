import { describe, expect, test } from "vitest";
import { leftoverAvailable, personTotal, suggestShares, validateShares } from "@/domain/portions";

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
      const step = [2, 10, 100][upTo(2)];
      const input = { eaters, guests: upTo(4), servingsToCook: upTo(20 * step) / step };
      const result = suggestShares(input);
      const context = JSON.stringify(input);

      expect(validateShares({ ...result, shares: Object.values(result.shares) }), context).toBe(true);
      for (const goal of goals) {
        const same = eaters.filter(({ kcalGoal }) => (kcalGoal || null) === (goal || null));
        const shares = same.map(({ personId }) => result.shares[personId]);
        if (shares.length) expect(Math.max(...shares) - Math.min(...shares), context).toBeLessThanOrEqual(1);
      }
      for (const higher of eaters) {
        for (const lower of eaters) {
          if (!lower.kcalGoal || (higher.kcalGoal ?? 0) <= lower.kcalGoal) continue;
          expect(result.shares[higher.personId], context).toBeGreaterThanOrEqual(result.shares[lower.personId]);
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

/** Mulberry32: the same numbers on every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
