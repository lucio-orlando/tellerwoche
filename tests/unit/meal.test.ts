import { describe, expect, test } from "vitest";
import { MEAL_ENDS } from "@/domain/dates";
import { dayTotalOf, keepLeftovers, SLOTS, withLeftoverShare } from "@/domain/meal";
import { suggestShares, validateShares } from "@/domain/portions";
import { seeded } from "./seeded";

test("the meals of a day are in the order in which they are eaten", () => {
  const byTime = Object.entries(MEAL_ENDS).sort(([, a], [, b]) => (a < b ? -1 : 1));
  expect(SLOTS).toEqual(byTime.map(([slot]) => slot));
});

describe("keeping leftovers that are already planned", () => {
  test("changes nothing as long as enough is left", () => {
    const portions = { shares: { a: 3000, b: 2000 }, guestShare: 1000, leftoverShare: 4000 };
    expect(keepLeftovers(portions, 0)).toBe(portions);
    expect(keepLeftovers(portions, 4000)).toBe(portions);
  });

  test("everybody at the table gets less by the same factor, guests too", () => {
    const portions = { shares: { a: 3000, b: 2000 }, guestShare: 1000, leftoverShare: 4000 };
    expect(keepLeftovers(portions, 7000)).toEqual({ shares: { a: 1500, b: 1000 }, guestShare: 500, leftoverShare: 7000 });
    expect(keepLeftovers(portions, 10_000)).toEqual({ shares: { a: 0, b: 0 }, guestShare: 0, leftoverShare: 10_000 });
  });

  test("less can be left over too, and everybody then gets more by the same factor", () => {
    const portions = { shares: { a: 3000, b: 2000 }, guestShare: 1000, leftoverShare: 4000 };
    expect(withLeftoverShare(portions, 1000)).toEqual({ shares: { a: 4500, b: 3000 }, guestShare: 1500, leftoverShare: 1000 });
    expect(withLeftoverShare(portions, 4000)).toEqual(portions);
  });

  test("holds for random meals: whole points, 10,000 in total, and never more for a lower goal", () => {
    const random = seeded(12);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    for (let run = 0; run < 2000; run++) {
      const eaters = Array.from({ length: 1 + upTo(5) }, (_, i) => ({ personId: `p${i}`, kcalGoal: upTo(4) ? 1000 + upTo(2500) : null }));
      const suggested = suggestShares({ eaters, guests: upTo(3), servingsToCook: 1 + upTo(1200) / 100 });
      const taken = upTo(10_000);
      const kept = keepLeftovers(suggested, taken);
      expect(validateShares({ ...kept, shares: Object.values(kept.shares) })).toBe(true);
      expect(kept.leftoverShare).toBe(Math.max(suggested.leftoverShare, taken));
      const bySize = eaters.map(({ personId }) => personId).sort((a, b) => suggested.shares[a]! - suggested.shares[b]!);
      for (const [i, id] of bySize.slice(1).entries()) {
        const smaller = bySize[i]!;
        const tolerance = suggested.shares[id] === suggested.shares[smaller] ? 1 : 0;
        expect(kept.shares[id]! + tolerance).toBeGreaterThanOrEqual(kept.shares[smaller]!);
      }
    }
  });
});

describe("the total of a day", () => {
  const total = (kcal: number, missing = 0) => ({ macros: { kcal, protein: kcal / 10, fat: 0, carbs: 0 }, missing });
  const meal = (figures: Record<string, ReturnType<typeof total>>, eaters = ["a", "b"], status: "planned" | "skipped" = "planned") => ({
    status, figures, eaters: eaters.map((personId) => ({ personId })),
  });

  test("adds up what a person eats, with the lines that are missing", () => {
    const meals = [meal({ a: total(500, 1), b: total(300, 1) }), meal({ a: total(200, 2) }, ["a"]), meal({ b: total(50) }, ["b"])];
    expect(dayTotalOf(meals, "a")).toEqual({ total: total(700, 3), uncounted: 0 });
    expect(dayTotalOf(meals, "b")).toEqual({ total: total(350, 1), uncounted: 0 });
  });

  test("counts the meals whose values nobody knows, only for those who eat them", () => {
    const meals = [meal({}, ["a"]), meal({}, ["a"]), meal({ a: total(100), b: total(100) })];
    expect(dayTotalOf(meals, "a")).toEqual({ total: total(100), uncounted: 2 });
    expect(dayTotalOf(meals, "b")).toEqual({ total: total(100), uncounted: 0 });
  });

  test("a skipped meal was not eaten, whatever it was", () => {
    const meals = [meal({ a: total(500) }, ["a"], "skipped"), meal({}, ["a"], "skipped")];
    expect(dayTotalOf(meals, "a")).toEqual({ total: total(0), uncounted: 0 });
  });
});
