import { describe, expect, test } from "vitest";
import { type Item, type Merge, mergeItems as merge, type Wanted } from "@/domain/shopping-merge";
import { seeded } from "./seeded";

const rice = (grams: number | null, mealIds = ["m1"]): Wanted => ({
  foodId: "rice", text: "Reis", grams, plannedGrams: null, section: "vorrat", mealIds,
});
const line = (text: string, mealId: string): Wanted => ({
  foodId: null, text, grams: null, plannedGrams: null, section: "sonstiges", mealIds: [mealId],
});
const item = (id: string, wanted: Wanted, more: Partial<Item> = {}): Item => ({
  ...wanted, id, state: "needed", origin: "plan", stockChangeId: null, ...more,
});

/** Most tests need no earlier list. */
const mergeItems = (existing: Item[], wanted: Wanted[], settledEarlier: Item[] = []) =>
  merge(existing, wanted, settledEarlier);

const NOTHING: Merge = { create: [], update: [], remove: [] };

describe("a food without an amount", () => {
  const milk = (plannedGrams: number | null): Wanted => ({ ...rice(null), plannedGrams });

  test("follows what the plan needs of it, and a settled one does not", () => {
    const open = item("i1", milk(200));
    expect(mergeItems([open], [milk(350)])).toEqual({ ...NOTHING, update: [{ ...open, plannedGrams: 350 }] });
    expect(mergeItems([open], [milk(null)])).toEqual({ ...NOTHING, update: [{ ...open, plannedGrams: null }] });
    expect(mergeItems([open], [milk(200.4)])).toEqual(NOTHING);
    expect(mergeItems([{ ...open, state: "have" }], [])).toEqual(NOTHING);
  });
});

describe("a food", () => {
  test("gets one open item with everything that is missing", () => {
    expect(mergeItems([], [rice(500, ["m2", "m1"])])).toEqual({
      ...NOTHING,
      create: [{
        foodId: "rice", text: "Reis", grams: 500, plannedGrams: null, section: "vorrat", state: "needed", origin: "plan",
        stockChangeId: null, mealIds: ["m1", "m2"],
      }],
    });
  });

  test("has its open item changed, not replaced", () => {
    const open = item("i1", rice(500));
    expect(mergeItems([open], [rice(700, ["m1", "m2"])])).toEqual({
      ...NOTHING,
      update: [{ ...open, grams: 700, mealIds: ["m1", "m2"] }],
    });
  });

  test("loses its open item when nothing is missing", () => {
    expect(mergeItems([item("i1", rice(500))], [])).toEqual({ ...NOTHING, remove: ["i1"] });
    expect(mergeItems([item("i1", rice(500))], [rice(0)])).toEqual({ ...NOTHING, remove: ["i1"] });
  });

  test.each(["bought", "have"] as const)("keeps an item marked %s and lists only the extra", (state) => {
    const settled = item("i1", rice(500), { state, stockChangeId: "s1" });
    // The stock has risen by 500 g, so of 700 g only 200 g are still missing.
    expect(mergeItems([settled], [rice(200)])).toEqual({
      ...NOTHING,
      create: [expect.objectContaining({ foodId: "rice", grams: 200, state: "needed" })],
    });
    expect(mergeItems([settled], [])).toEqual(NOTHING);
    expect(mergeItems([settled, item("i2", rice(200))], [rice(300)]).update).toEqual([item("i2", rice(300))]);
  });

  test("has one open item again after a purchase is undone", () => {
    const [undone, extra] = [item("i1", rice(500)), item("i2", rice(200))];
    const expected = { ...NOTHING, update: [item("i1", rice(700))], remove: ["i2"] };
    expect(mergeItems([undone, extra], [rice(700)])).toEqual(expected);
    expect(mergeItems([extra, undone], [rice(700)])).toEqual(expected);
  });

  test("keeps its amount if less than 1 g has changed", () => {
    expect(mergeItems([item("i1", rice(500))], [rice(500.99)])).toEqual(NOTHING);
    expect(mergeItems([item("i1", rice(500))], [rice(499.01)])).toEqual(NOTHING);
    // 1 g apart on paper, but 0.9999999999999996 in binary.
    expect(mergeItems([item("i1", rice(3.35))], [rice(4.35)]).update).toHaveLength(1);
  });

  test("is listed however little is wanted, and follows small amounts closely", () => {
    expect(mergeItems([], [rice(0.5)]).create).toMatchObject([{ grams: 0.5 }]);
    // Otherwise the rest would only come on the list when the first meals are eaten.
    for (const grams of [0.6, 1]) {
      expect(mergeItems([item("i1", rice(0.5))], [rice(grams)]).update).toMatchObject([{ grams }]);
    }
    expect(mergeItems([item("i1", rice(5))], [rice(5.5)]).update).toMatchObject([{ grams: 5.5 }]);
    expect(mergeItems([item("i1", rice(0.5))], [rice(0.501)])).toEqual(NOTHING);
  });

  test("follows other meals, names and sections even if the amount stays", () => {
    const open = item("i1", rice(500, ["m2", "m1"]));
    expect(mergeItems([open], [rice(500, ["m1", "m2", "m1"])])).toEqual(NOTHING);
    expect(mergeItems([open], [rice(500.4, ["m1"])]).update).toEqual([{ ...open, mealIds: ["m1"] }]);
    for (const change of [{ text: "Basmatireis" }, { section: "sonstiges" as const }]) {
      const changed = { ...rice(500, ["m1", "m2"]), ...change };
      expect(mergeItems([open], [changed]).update).toEqual([item("i1", changed)]);
    }
  });

  test("has no amount when it is simply tracked", () => {
    expect(mergeItems([], [rice(null)]).create).toEqual([expect.objectContaining({ foodId: "rice", grams: null })]);
    expect(mergeItems([item("i1", rice(null))], [rice(null)])).toEqual(NOTHING);
    expect(mergeItems([item("i1", rice(500))], [rice(null)]).update).toEqual([item("i1", rice(null))]);
    expect(mergeItems([item("i1", rice(null))], [rice(500)]).update).toEqual([item("i1", rice(500))]);
  });

  test("can be wanted only once, as its stock would count twice", () => {
    expect(() => mergeItems([], [rice(200, ["m1"]), rice(300, ["m2"])])).toThrow("only once");
  });
});

describe("a line without a food or weight", () => {
  const coriander = line("1 Bund Koriander", "m1");

  test("is listed on its own under its text, once for every time it is planned", () => {
    const wanted = [coriander, line("1 Bund Koriander", "m2"), line("etwas Koriander", "m1"), coriander];
    const { create } = mergeItems([], wanted);
    expect(create.map(({ text, mealIds }) => `${mealIds} ${text}`)).toEqual([
      "m1 1 Bund Koriander", "m1 1 Bund Koriander", "m2 1 Bund Koriander", "m1 etwas Koriander",
    ]);
  });

  test("does not come back once it is settled, as no stock remembers it", () => {
    const settled = item("i1", coriander, { state: "bought" });
    expect(mergeItems([settled], [coriander])).toEqual(NOTHING);
    expect(mergeItems([settled], [coriander, line("1 Bund Koriander", "m2")]).create).toEqual([
      expect.objectContaining({ mealIds: ["m2"] }),
    ]);
    expect(mergeItems([settled, item("i2", coriander)], [coriander])).toEqual({ ...NOTHING, remove: ["i2"] });
  });

  test("does not come back on the next list either", () => {
    const earlier = [item("e1", coriander, { state: "bought" })];
    expect(mergeItems([], [coriander], earlier)).toEqual(NOTHING);
    expect(mergeItems([item("i1", coriander)], [coriander], earlier)).toEqual({ ...NOTHING, remove: ["i1"] });
    expect(mergeItems([], [coriander, coriander], earlier).create).toHaveLength(1);
  });

  test("comes back if nobody settled it on the earlier list, or it was a manual item", () => {
    const earlier = [
      item("e1", coriander),
      item("e2", coriander, { state: "bought", origin: "manual" }),
      item("e3", line("1 Bund Koriander", "m2"), { state: "have" }),
    ];
    expect(mergeItems([], [coriander], earlier).create).toMatchObject([{ mealIds: ["m1"] }]);
  });

  test("goes when its meal goes", () => {
    expect(mergeItems([item("i1", coriander)], [])).toEqual({ ...NOTHING, remove: ["i1"] });
  });
});

describe("two lines of one meal with the same text, for foods of different sections", () => {
  const [bread, spice]: [Wanted, Wanted] = [{ ...line("2 davon", "m1"), section: "brot" }, { ...line("2 davon", "m1"), section: "gewuerze_oel" }];

  test("do not change places, whatever IDs they have got", () => {
    for (const [one, other] of [["i1", "i2"], ["i2", "i1"]] as const) {
      expect(mergeItems([item(one, bread), item(other, spice)], [bread, spice])).toEqual(NOTHING);
    }
  });

  test("leave the other one open when one is settled, on this list or an earlier one", () => {
    for (const [done, left] of [[bread, spice], [spice, bread]] as const) {
      const [settled, open] = [item("i1", done, { state: "bought" }), item("i2", left)];
      expect(mergeItems([settled, open], [bread, spice])).toEqual(NOTHING);
      expect(mergeItems([open], [bread, spice], [settled])).toEqual(NOTHING);
    }
  });

  test("still follow a food that has moved to another section", () => {
    const moved: Wanted = { ...spice, section: "vorrat" };
    expect(mergeItems([item("i1", spice), item("i2", bread)], [bread, moved]).update).toEqual([item("i1", moved)]);
    expect(mergeItems([item("i1", spice, { state: "have" })], [moved])).toEqual(NOTHING);
  });
});

test("manual items never change and never stand for a planned one", () => {
  const manual = item("i1", rice(300, []), { origin: "manual" });
  const text = item("i2", line("1 Bund Koriander", "m1"), { origin: "manual", state: "bought" });
  expect(mergeItems([manual, text], [])).toEqual(NOTHING);
  expect(mergeItems([manual, text], [rice(500), line("1 Bund Koriander", "m1")])).toMatchObject({
    create: [{ text: "Reis", grams: 500 }, { text: "1 Bund Koriander" }], update: [], remove: [],
  });
});

test("a food that was settled on an earlier list is in stock and changes nothing", () => {
  const earlier = [item("e1", rice(500), { state: "bought" })];
  expect(mergeItems([], [rice(200)], earlier).create).toMatchObject([{ grams: 200 }]);
});

test("holds its rules for random lists", () => {
  const random = seeded(15);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  const pick = <T>(items: readonly T[]) => items[upTo(items.length - 1)]!;
  const shuffled = <T>(items: T[]) =>
    items.map((some) => ({ some, at: random() })).sort((a, b) => a.at - b.at).map(({ some }) => some);
  // Amounts lie close together, so that differences around 1 g are common.
  const grams = () => pick([null, 0, 0.1 + 0.2, 1, upTo(40) / 10, 500 + upTo(30) / 10, 1000 / 3]);
  const meals = () => ["m1", "m2", "m3"].filter(() => random() < 0.5);
  const someLine = () => line(pick(["Koriander", "Backpapier"]), pick(["m1", "m2"]));
  const someFood = (foodId: string): Wanted => ({ ...rice(grams(), meals()), foodId, text: pick([foodId, "Reis"]) });

  for (let run = 0; run < 3000; run++) {
    const existing = Array.from({ length: upTo(8) }, (_, i) =>
      item(`i${i}`, random() < 0.6 ? someFood(pick(["a", "b", "c"])) : someLine(), {
        state: pick(["needed", "needed", "have", "bought"]),
        origin: pick(["plan", "plan", "manual"]),
      }),
    );
    const foods = ["a", "b", "c", "d"].filter(() => random() < 0.6).map(someFood);
    const wanted = [...foods, ...Array.from({ length: upTo(4) }, someLine)];
    const earlier = Array.from({ length: upTo(3) }, (_, i) =>
      item(`e${i}`, random() < 0.3 ? someFood("a") : someLine(), { state: pick(["needed", "have", "bought"]) }),
    );
    const context = JSON.stringify({ existing, wanted, earlier });

    const result = mergeItems(existing, wanted, earlier);
    const merged = apply(existing, result);
    expect(mergeItems(merged, wanted, earlier), context).toEqual(NOTHING);
    expect(mergeItems(shuffled(existing), shuffled(wanted), shuffled(earlier)), context).toEqual(result);

    const isFixed = ({ state, origin }: Item) => state !== "needed" || origin === "manual";
    expect(merged.filter(isFixed), context).toEqual(existing.filter(isFixed));

    const open = merged.filter((some) => !isFixed(some));
    for (const foodId of ["a", "b", "c", "d"]) {
      const items = open.filter((some) => some.foodId === foodId);
      const need = foods.find((some) => some.foodId === foodId);
      expect(items.length, context).toBeLessThanOrEqual(1);
      expect(items.length > 0, context).toBe(need !== undefined && need.grams !== 0);
      if (need?.grams === null) expect(items[0]!.grams, context).toBeNull();
      else expect(Math.abs((items[0]?.grams ?? 0) - (need?.grams ?? 0)), context).toBeLessThan(1);
    }
    for (const text of ["Koriander", "Backpapier"]) {
      for (const mealId of ["m1", "m2"]) {
        const same = (some: Wanted) => some.foodId === null && some.text === text && some.mealIds[0] === mealId;
        const all = [...merged, ...earlier].filter(same);
        const settled = all.filter((some) => some.origin === "plan" && some.state !== "needed");
        const missing = Math.max(0, wanted.filter(same).length - settled.length);
        expect(open.filter(same), context).toHaveLength(missing);
      }
    }
  }
});

function apply(existing: Item[], { create, update, remove }: Merge): Item[] {
  const changed = new Map(update.map((some) => [some.id, some]));
  return [
    ...existing.filter(({ id }) => !remove.includes(id)).map((some) => changed.get(some.id) ?? some),
    ...create.map((some, i) => ({ ...some, id: `new${i}` })),
  ];
}
