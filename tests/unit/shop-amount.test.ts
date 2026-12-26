import { describe, expect, test } from "vitest";
import { amountToBuy, isEnough } from "@/domain/shop-amount";
import type { Portion } from "@/domain/units";

const LEEK: Portion[] = [{ unit: "el", grams: 10 }, { unit: "stueck", grams: 100 }];

describe("what somebody buys", () => {
  test.each([
    [250, 300],
    [215, 300],
    // Two pieces, and they count as what they are bought for, or cooking would use more than there is.
    [214, 214],
    [210, 210],
    [200, 200],
    [200.4, 200.4],
    [299.9, 300],
    [115, 200],
    [114, 114],
    // Nobody can cook with nothing.
    [60, 100],
    [14, 100],
    [0.5, 100],
  ])("for %d g in pieces of 100 g is %d g", (grams, expected) => {
    expect(amountToBuy(grams, LEEK)).toBe(expected);
  });

  test("is exact if nobody knows what a piece weighs", () => {
    expect(amountToBuy(214.3, [])).toBe(214.3);
    expect(amountToBuy(214.3, [{ unit: "packung", grams: 100 }, { unit: "stueck", grams: 0 }])).toBe(214.3);
  });

  test("has no more decimals than the stock", () => {
    expect(amountToBuy(100, [{ unit: "stueck", grams: 33.3333 }])).toBe(100);
    expect(amountToBuy(1, [{ unit: "stueck", grams: 0.1 }])).toBe(1);
  });
});

describe("a rest that is still missing", () => {
  test("is not worth a whole piece, if only a bit of the last one is missing", () => {
    expect(isEnough({ missing: 10, needed: 210 }, LEEK)).toBe(true);
    expect(isEnough({ missing: 14.9, needed: 114.9 }, LEEK)).toBe(true);
    expect(isEnough({ missing: 15, needed: 215 }, LEEK)).toBe(false);
    expect(isEnough({ missing: 110, needed: 310 }, LEEK)).toBe(false);
  });

  test("is, if less than a piece is needed at all", () => {
    expect(isEnough({ missing: 10, needed: 10 }, LEEK)).toBe(false);
    expect(isEnough({ missing: 10, needed: 60 }, LEEK)).toBe(false);
  });

  test("counts to the gram if nobody knows what a piece weighs", () => {
    expect(isEnough({ missing: 10, needed: 210 }, [])).toBe(false);
  });

  test("is always enough once somebody has bought what the list says", () => {
    for (let needed = 1; needed < 1200; needed += 7) {
      for (const stock of [0, 5, 40, 100, 333.3]) {
        const missing = needed - stock;
        if (missing <= 0 || isEnough({ missing, needed }, LEEK)) continue;
        const rest = missing - amountToBuy(missing, LEEK);
        expect(rest, `${needed} g with ${stock} g at home`).toBeLessThanOrEqual(0);
      }
    }
  });
});
