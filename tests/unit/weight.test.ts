import { describe, expect, test } from "vitest";
import { addDays, daysOf } from "@/domain/dates";
import { averageOn, chartOf, readWeight, type Weighing, weekChange } from "@/domain/weight";

const TODAY = "2026-12-26";
/** What was measured, in kilos, by how many days ago that was. */
const measured = (byDaysAgo: Record<number, number>): Weighing[] =>
  Object.entries(byDaysAgo).map(([daysAgo, kilos]) => ({ day: addDays(TODAY, -Number(daysAgo)), weight: Math.round(kilos * 1000) }));
const kilosOf = (chart: ReturnType<typeof chartOf>) => chart!.ticks.map((grams) => grams / 1000);

test.each([
  ["72.4", 72_400], ["72,4", 72_400], ["72", 72_000], [" 72.4 ", 72_400], ["72.4 kg", 72_400], ["72,4KG", 72_400],
  ["100.0", 100_000], ["20", 20_000], ["400", 400_000], ["81.3", 81_300], ["69.7", 69_700],
])("%j is read as %i g", (typed, grams) => {
  expect(readWeight(typed)).toBe(grams);
});

test.each([
  "", " ", "19.9", "400.1", "0", "7.24", "724", "-72", "+72", "72.45", "72.", ".5", "72.4.1", "72 4", "1e2", "0x50", "72 lb", "kg", "zwei",
  "٧٢", "Infinity", "NaN", "72\n4", " ".repeat(100_000) + "x", "7".repeat(100_000),
])("%.20j is no weight", (typed) => {
  expect(readWeight(typed)).toBeNull();
});

describe("the average of a day", () => {
  test.each<[string, Record<number, number>, number | null, number]>([
    ["nothing", {}, null, 3],
    ["one measurement", { 0: 72 }, null, 2],
    ["two", { 0: 72, 1: 73 }, null, 1],
    ["three", { 0: 72, 1: 73, 2: 74 }, 73_000, 0],
    ["three with days between, none today", { 1: 72, 4: 72.3, 6: 72.9 }, 72_400, 0],
    ["the seventh day back does not count", { 0: 72, 1: 73, 7: 90 }, null, 1],
    ["all seven", { 0: 70, 1: 71, 2: 72, 3: 73, 4: 74, 5: 75, 6: 76, 7: 200 }, 73_000, 0],
  ])("%s", (_name, byDaysAgo, average, missing) => {
    expect(averageOn(measured(byDaysAgo), TODAY)).toEqual({ average, missing });
  });

  test("counts nothing that comes later", () => {
    expect(averageOn(measured({ 0: 90, 1: 72, 2: 72, 3: 72 }), addDays(TODAY, -1))).toEqual({ average: 72_000, missing: 0 });
  });

  test.each(["2026-03-29", "2026-10-25", "2027-01-01", "2028-03-01"])("goes back seven days on %s as well", (day) => {
    const week = daysOf(addDays(day, -6), day).map((day) => ({ day, weight: 70_000 }));
    const before = { day: addDays(day, -7), weight: 140_000 };
    expect(averageOn([before, ...week], day)).toEqual({ average: 70_000, missing: 0 });
  });
});

describe("the change since a week ago", () => {
  const thisWeek = { 0: 72, 1: 72.3, 2: 72.6 };
  test.each<[string, Record<number, number>, number | null]>([
    ["less", { ...thisWeek, 7: 72.6, 8: 72.6, 9: 72.6 }, -300],
    ["more", { ...thisWeek, 7: 72, 8: 72, 9: 72 }, 300],
    ["the same", { ...thisWeek, 7: 72.3, 8: 72.3, 9: 72.3 }, 0],
    // Both are shown with one decimal, and the change has to be the one between what is shown.
    ["73.2 to 72.35, shown as 72.4", { 0: 72.3, 1: 72.3, 2: 72.4, 3: 72.4, 7: 73.2, 8: 73.2, 9: 73.2 }, -800],
    ["72.43 to 72.47, shown as 72.4 and 72.5", { 0: 72.4, 1: 72.5, 2: 72.5, 7: 72.4, 8: 72.4, 9: 72.5 }, 100],
    ["72.47 to 72.53, shown as 72.5 both", { 0: 72.5, 1: 72.5, 2: 72.6, 7: 72.4, 8: 72.5, 9: 72.5 }, 0],
    ["no average a week ago", { ...thisWeek, 7: 72, 8: 72 }, null],
    ["no average today", { 0: 72, 7: 72, 8: 72, 9: 72 }, null],
  ])("%s", (_name, byDaysAgo, change) => {
    expect(weekChange(measured(byDaysAgo), TODAY)).toBe(change);
  });
});

describe("the chart", () => {
  test("has none without a measurement in the period", () => {
    expect(chartOf([], TODAY, 31)).toBeNull();
    expect(chartOf(measured({ 31: 72 }), TODAY, 31)).toBeNull();
    expect(chartOf(measured({ 30: 72 }), TODAY, 31)).not.toBeNull();
  });

  test("one value stands in the middle of 2 kg, without a line", () => {
    const chart = chartOf(measured({ 0: 72 }), TODAY, 31)!;
    expect(chart.dots).toEqual([{ x: 98.39, y: 50 }]);
    expect(kilosOf(chart)).toEqual([73, 72, 71]);
    expect(chart).toMatchObject({ lines: [], averages: null, lowest: 72_000, highest: 72_000, count: 1 });
  });

  test("two values are two dots without a line", () => {
    expect(chartOf(measured({ 0: 72, 1: 72.5 }), TODAY, 31)).toMatchObject({ count: 2, lines: [], averages: null });
  });

  test.each<[string, number[], number[]]>([
    ["all equal", [80, 80, 80], [81, 80, 79]],
    ["all equal between two whole kilos", [80.2, 80.2, 80.2], [82, 81, 80, 79]],
    ["80 to 81 kg", [80, 80.2, 81], [82, 81, 80, 79]],
    ["exactly 2 kg", [79, 81], [81, 80, 79]],
    ["a few kilos", [70, 74], [74, 73, 72, 71, 70]],
    ["many", [70, 82], [85, 80, 75, 70]],
    ["everything that is allowed", [20, 400], [400, 300, 200, 100, 0]],
  ])("the axis for %s", (_name, kilos, ticks) => {
    expect(kilosOf(chartOf(measured(Object.fromEntries(kilos.entries())), TODAY, 31))).toEqual(ticks);
  });

  test("0.2 kg never look like more than a tenth of the height", () => {
    const { dots } = chartOf(measured({ 0: 80, 1: 80.2 }), TODAY, 31)!;
    expect(Math.abs(dots[0]!.y - dots[1]!.y)).toBeLessThanOrEqual(10);
  });

  test("higher weights stand higher, and later days further right", () => {
    const { dots } = chartOf(measured({ 0: 82, 10: 80 }), TODAY, 31)!;
    const [early, late] = dots.toSorted((a, b) => a.x - b.x);
    expect(early!.y).toBeGreaterThan(late!.y);
  });

  test("the line stops in a gap, starts again after it, and also counts what lies before the period", () => {
    const week = (from: number) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [from + i, 72]));
    const { lines } = chartOf(measured({ ...week(0), ...week(40), 91: 72, 92: 72, 93: 72 }), TODAY, 92)!;
    // Of the first three measurements, two lie before the period.
    expect(lines.map((line) => line.length)).toEqual([5, 9, 5]);
    expect(lines[0]![0]!.x).toBeCloseTo(0.54);
    expect(lines.at(-1)!.at(-1)!.x).toBeCloseTo(99.46);
  });

  test("an average of a single day is a line of one point", () => {
    const { lines, averages } = chartOf(measured({ 0: 73, 1: 72, 2: 71, 20: 72 }), TODAY, 31)!;
    expect(lines).toEqual([[{ x: 98.39, y: 50 }]]);
    expect(averages).toEqual({ first: { day: TODAY, average: 72_000 }, last: { day: TODAY, average: 72_000 } });
  });

  test("says on which days the first and the last average are, however far from both ends", () => {
    const { averages } = chartOf(measured({ 22: 75, 23: 75.1, 24: 75.2, 25: 75.3 }), TODAY, 31)!;
    expect(averages).toEqual({ first: { day: addDays(TODAY, -23), average: 75_200 }, last: { day: addDays(TODAY, -18), average: 75_100 } });
  });

  test("400 values: a year of them, all inside", () => {
    const all = measured(Object.fromEntries(Array.from({ length: 400 }, (_, i) => [i, 70 + (i % 9) / 10])));
    const { dots, lines, count, averages } = chartOf(all, TODAY, 365)!;
    expect([count, dots.length, lines.length, lines[0]!.length]).toEqual([365, 365, 1, 365]);
    expect(averages!.first.day).toBe(addDays(TODAY, -364));
    expect(averages!.last).toEqual({ day: TODAY, average: expect.closeTo(averageOn(all, TODAY).average!) });
    for (const { x, y } of [...dots, ...lines.flat()]) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x, y)).toBeLessThanOrEqual(100);
    }
  });

  test("names three days, in the middle of each third", () => {
    expect(chartOf(measured({ 0: 72 }), TODAY, 31)!.days).toEqual(["2026-12-01", "2026-12-11", "2026-12-21"]);
    expect(chartOf(measured({ 0: 72 }), TODAY, 365)!.days).toEqual(["2026-02-25", "2026-06-27", "2026-10-27"]);
  });

  test("leaves out what lies ahead", () => {
    expect(chartOf(measured({ "-1": 90, 0: 72 }), TODAY, 31)).toMatchObject({ count: 1, highest: 72_000 });
  });
});
