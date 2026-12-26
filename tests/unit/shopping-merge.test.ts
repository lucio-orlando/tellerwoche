import { describe, expect, test } from "vitest";
import { type Item, type Merge, mergeItems, type Wanted } from "@/domain/shopping-merge";
import { seeded } from "./seeded";

const rice = (grams: number | null, mealIds = ["m1"]): Wanted => ({
  foodId: "rice", text: "Reis", grams, section: "vorrat", mealIds,
});
const line = (text: string, mealId: string): Wanted => ({
  foodId: null, text, grams: null, section: "sonstiges", mealIds: [mealId],
});
const item = (id: string, wanted: Wanted, more: Partial<Item> = {}): Item => ({
  ...wanted, id, state: "needed", origin: "plan", stockChangeId: null, ...more,
});

const NOTHING: Merge = { create: [], update: [], remove: [] };

describe("a food", () => {
  test("gets one open item with everything that is missing", () => {
    expect(mergeItems([], [rice(500, ["m2", "m1"])])).toEqual({
      ...NOTHING,
      create: [{
        foodId: "rice", text: "Reis", grams: 500, section: "vorrat", state: "needed", origin: "plan",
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

  test("ignores differences under 1 g", () => {
    expect(mergeItems([], [rice(0.99)])).toEqual(NOTHING);
    expect(mergeItems([], [rice(0.1 + 0.2)])).toEqual(NOTHING);
    expect(mergeItems([], [rice(1)]).create).toHaveLength(1);
    expect(mergeItems([item("i1", rice(500))], [rice(500.99)])).toEqual(NOTHING);
    expect(mergeItems([item("i1", rice(500))], [rice(499.01)])).toEqual(NOTHING);
    expect(mergeItems([item("i1", rice(1.2))], [rice(0.5)])).toEqual(NOTHING);
    expect(mergeItems([item("i1", rice(1.2))], [rice(0.1)])).toEqual({ ...NOTHING, remove: ["i1"] });
    // 1 g apart, but not in binary: 1.1 - 0.1 is 1.0, while 4.35 - 3.35 is 0.9999999999999996.
    expect(mergeItems([item("i1", rice(3.35))], [rice(4.35)]).update).toHaveLength(1);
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
    expect(mergeItems([item("i1", rice(null))], [rice(0.5)])).toEqual({ ...NOTHING, remove: ["i1"] });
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

  test("goes when its meal goes", () => {
    expect(mergeItems([item("i1", coriander)], [])).toEqual({ ...NOTHING, remove: ["i1"] });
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

test("holds its rules for random lists", () => {
  const random = seeded(15);
  const upTo = (n: number) => Math.floor(random() * (n + 1));
  const pick = <T>(items: readonly T[]) => items[upTo(items.length - 1)];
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
    const context = JSON.stringify({ existing, wanted });

    const merge = mergeItems(existing, wanted);
    const merged = apply(existing, merge);
    expect(mergeItems(merged, wanted), context).toEqual(NOTHING);
    expect(mergeItems(shuffled(existing), shuffled(wanted)), context).toEqual(merge);

    const isFixed = ({ state, origin }: Item) => state !== "needed" || origin === "manual";
    expect(merged.filter(isFixed), context).toEqual(existing.filter(isFixed));

    const open = merged.filter((some) => !isFixed(some));
    for (const foodId of ["a", "b", "c", "d"]) {
      const items = open.filter((some) => some.foodId === foodId);
      const need = foods.find((some) => some.foodId === foodId);
      expect(items.length, context).toBeLessThanOrEqual(1);
      if (need?.grams === null) expect(items, context).toMatchObject([{ grams: null }]);
      else expect(Math.abs((items[0]?.grams ?? 0) - (need?.grams ?? 0)), context).toBeLessThan(1);
    }
    for (const text of ["Koriander", "Backpapier"]) {
      for (const mealId of ["m1", "m2"]) {
        const same = (some: Wanted) => some.foodId === null && some.text === text && some.mealIds[0] === mealId;
        const settled = merged.filter((some) => same(some) && some.origin === "plan" && some.state !== "needed");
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
