import { describe, expect, test } from "vitest";
import { packageSizes } from "@/domain/package-sizes";

describe("larger packages than what is needed", () => {
  test("are the usual sizes in a shop", () => {
    expect(packageSizes(200, [])).toEqual([250, 500, 1000]);
    expect(packageSizes(250, [])).toEqual([500, 1000, 1500]);
    expect(packageSizes(10, [])).toEqual([50, 100, 250]);
    expect(packageSizes(1999.9996, [])).toEqual([2500, 5000, 10_000]);
    expect(packageSizes(2600, [])).toEqual([5000, 10_000]);
    expect(packageSizes(20_000, [])).toEqual([]);
  });

  test("are whole packs, if the household knows what one weighs", () => {
    expect(packageSizes(300, [{ unit: "packung", grams: 400 }])).toEqual([400, 800, 1200]);
    expect(packageSizes(400, [{ unit: "packung", grams: 400 }])).toEqual([800, 1200, 1600]);
    expect(packageSizes(900, [{ unit: "dose", grams: 1 }, { unit: "packung", grams: 400 }])).toEqual([1200, 1600, 2000]);
  });

  test("are whole pieces of what is counted", () => {
    const onion = [{ unit: "stueck", grams: 110 }] as const;
    expect(packageSizes(220, onion)).toEqual([330, 440, 550]);
    expect(packageSizes(110, onion)).toEqual([220, 330, 440]);
    expect(packageSizes(990, onion)).toEqual([1100, 1210, 1320]);
  });

  test("are the usual sizes for more pieces than anybody counts", () => {
    expect(packageSizes(450, [{ unit: "stueck", grams: 15 }])).toEqual([500, 1000, 1500]);
    // Twelve, thirteen and fourteen would be one number and two weights.
    expect(packageSizes(165, [{ unit: "stueck", grams: 15 }])).toEqual([250, 500, 1000]);
    expect(packageSizes(660, [{ unit: "stueck", grams: 55, isCounted: true }])).toEqual([715, 770, 825]);
    expect(packageSizes(450, [{ unit: "stueck", grams: 15 }, { unit: "packung", grams: 300 }])).toEqual([600, 900, 1200]);
  });

  test("are packs with a whole number of pieces, and else pieces", () => {
    const eggs = (pack: number) => [{ unit: "stueck", grams: 55 }, { unit: "packung", grams: pack }] as const;
    expect(packageSizes(3 * 55, eggs(330))).toEqual([6 * 55, 12 * 55, 18 * 55]);
    expect(packageSizes(6 * 55, eggs(330))).toEqual([12 * 55, 18 * 55, 24 * 55]);
    // Somebody has weighed the pack.
    expect(packageSizes(3 * 55, eggs(325))).toEqual([6 * 55, 12 * 55, 18 * 55]);
    expect(packageSizes(3 * 55, eggs(300))).toEqual([4 * 55, 5 * 55, 6 * 55]);
    expect(packageSizes(3 * 55, eggs(5))).toEqual([4 * 55, 5 * 55, 6 * 55]);
  });

  test("ignore a weight of nothing", () => {
    expect(packageSizes(200, [{ unit: "stueck", grams: 0 }])).toEqual([250, 500, 1000]);
  });
});
