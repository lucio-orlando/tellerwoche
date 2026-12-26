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
    expect(packageSizes(130, onion)).toEqual([220, 330, 440]);
    expect(packageSizes(205, onion)).toEqual([330, 440, 550]);
  });

  test("are more than a whole piece that was rounded down", () => {
    expect(packageSizes(329.9, [{ unit: "stueck", grams: 110 }])).toEqual([440, 550, 660]);
  });

  test("ignore a weight of nothing", () => {
    expect(packageSizes(200, [{ unit: "stueck", grams: 0 }])).toEqual([250, 500, 1000]);
  });
});
