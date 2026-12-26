import { describe, expect, test } from "vitest";
import {
  automaticSplit, cook, divideAutomatically, invite, leastToCook, leftoverOf, movePortion, newTable, reservedOf, splitOf, type Table,
  takesFromOthers, toggleEater,
} from "@/app/(app)/plan/table";

const goals = { anna: 2000, beat: 3000, mia: null };
const hidden = { ...goals, beat: undefined };
const table = (eaters: string[], more: Partial<Table> = {}): Table => ({ ...newTable(eaters), ...more });

test("there is one serving for everybody, and it stays so while people come and go", () => {
  expect(newTable(["anna", "beat"])).toEqual({ eaters: ["anna", "beat"], guests: 0, cooked: 2, byHand: null });
  const three = toggleEater(newTable(["anna", "beat"]), "mia");
  expect(three).toMatchObject({ eaters: ["anna", "beat", "mia"], cooked: 3 });
  expect(invite(three, 5)).toMatchObject({ guests: 5, cooked: 8 });
  expect(toggleEater(three, "anna")).toMatchObject({ eaters: ["beat", "mia"], cooked: 2 });
});

test("whoever has chosen how much to cook keeps that", () => {
  const more = cook(newTable(["anna", "beat"]), 5);
  expect(toggleEater(more, "mia").cooked).toBe(5);
  expect(invite(more, 1).cooked).toBe(5);
});

test("at least one serving is cooked, even for nobody", () => {
  const nobody = toggleEater(newTable(["anna"]), "anna");
  expect(nobody).toMatchObject({ eaters: [], cooked: 1 });
  expect(leftoverOf(nobody, goals)).toBe(10_000);
});

test("the automatic split follows the goals", () => {
  expect(automaticSplit(newTable(["anna", "beat"]), goals)).toEqual({ shares: { anna: 4000, beat: 6000 }, guestShare: 0, leftoverShare: 0 });
});

test("with a hidden goal nobody guesses the split, but what is left over is known", () => {
  const four = cook(newTable(["anna", "beat"]), 4);
  expect(automaticSplit(four, hidden)).toBeNull();
  expect(leftoverOf(four, hidden)).toBe(5000);
  // Who does not eat plays no part.
  expect(automaticSplit(newTable(["anna", "mia"]), hidden)).not.toBeNull();
});

test("what is stored is shown as long as nothing about the table changes", () => {
  const split = { shares: { anna: 4100, beat: 5900 }, guestShare: 0, leftoverShare: 0 };
  const stored = { eaters: ["anna", "beat"], guests: 0, cooked: 2, split };
  const now = table(["anna", "beat"], { stored });
  expect(automaticSplit(now, hidden)).toBe(split);
  expect(automaticSplit(toggleEater(now, "mia"), hidden)).toBeNull();
  expect(automaticSplit(toggleEater(toggleEater(now, "anna"), "anna"), hidden)).toBe(split);
});

test("changing one portion divides by hand from what stood there before", () => {
  const now = movePortion(newTable(["anna", "beat"]), "beat", -1, goals);
  expect(now.byHand).toEqual({ shares: { anna: 4000, beat: 5000 }, guestShare: 0, leftoverShare: 1000 });
  expect(leftoverOf(now, goals)).toBe(1000);
});

test("by hand, somebody who joins brings a serving along", () => {
  const byHand = movePortion(newTable(["anna", "beat"]), "beat", -1, goals);
  const joined = toggleEater(byHand, "mia");
  expect(joined.cooked).toBe(3);
  expect(joined.byHand!.shares).toEqual({ anna: 2667, beat: 3333, mia: 3333 });
  const left = toggleEater(joined, "mia");
  expect(left.cooked).toBe(2);
  expect(Object.keys(left.byHand!.shares)).toEqual(["anna", "beat"]);
  expect(invite(byHand, 1)).toMatchObject({ cooked: 3, guests: 1, byHand: { guestShare: 3333 } });
});

describe("a dish whose leftovers are planned already", () => {
  const split = { shares: { anna: 2500, beat: 2500 }, guestShare: 0, leftoverShare: 5000 };
  /** Four servings for two, and the other two are for tomorrow. */
  const four = table(["anna", "beat"], { cooked: 4, planned: { share: 5000, cooked: 4 }, stored: { eaters: ["anna", "beat"], guests: 0, cooked: 4, split } });

  test("they keep their servings, however much is cooked", () => {
    expect(reservedOf(four)).toBe(5000);
    expect(reservedOf(cook(four, 8))).toBe(2500);
    expect(reservedOf(cook(four, 7))).toBe(2857);
    expect(cook(cook(four, 7), 4)).toEqual(four);
  });

  test("a serving that could not be stored exactly is still one", () => {
    const third = table(["anna"], { cooked: 3, planned: { share: 3333, cooked: 3 } });
    expect(reservedOf(third)).toBe(3333);
    expect(reservedOf(cook(third, 2))).toBe(5000);
    expect(leastToCook(table(["anna"], { cooked: 7, planned: { share: 1429, cooked: 7 } }))).toBe(2);
  });

  test("whoever joins gets a serving of their own", () => {
    expect(invite(four, 1)).toMatchObject({ guests: 1, cooked: 5 });
    expect(toggleEater(four, "mia")).toMatchObject({ cooked: 5 });
    expect(toggleEater(four, "beat")).toMatchObject({ cooked: 3 });
    expect(leftoverOf(invite(four, 1), goals)).toBe(4000);
  });

  test("what is left over beyond them is used first", () => {
    const six = cook(four, 6);
    expect(invite(six, 2).cooked).toBe(6);
    expect(invite(six, 3).cooked).toBe(7);
  });

  test("less is only cooked as long as they and everybody at the table get their servings", () => {
    expect(leastToCook(four)).toBe(4);
    expect(leastToCook(cook(four, 6))).toBe(4);
    expect(leastToCook(newTable(["anna", "beat"]))).toBe(1);
    expect(leastToCook(table(["anna"], { cooked: 4, planned: { share: 3500, cooked: 4 } }))).toBe(3);
  });

  test("divided by hand, the table gives way instead", () => {
    const byHand = movePortion(four, "anna", 1, goals);
    expect(byHand.byHand!.leftoverShare).toBe(5000);
    expect(leastToCook(byHand)).toBe(3);
    expect(cook(byHand, 3).byHand!.leftoverShare).toBe(6667);
    expect(divideAutomatically(cook(byHand, 3))).toMatchObject({ byHand: null, cooked: 4 });
  });

  test("a change by hand never takes from them", () => {
    for (const cooked of [3, 4, 5, 7, 9]) {
      let now = cook(movePortion(four, "anna", 1, goals), cooked);
      for (let i = 0; i < 20; i++) now = movePortion(now, "beat", 1, goals);
      now = toggleEater(invite(now, 3), "mia");
      expect(now.byHand!.leftoverShare).toBeGreaterThanOrEqual(reservedOf(now));
    }
  });
});

test("more for one is only taken from the others once nothing is left over", () => {
  const three = cook(newTable(["anna", "beat"]), 3);
  const splitNow = splitOf(three, goals)!;
  expect(takesFromOthers(splitNow, "anna", 3)).toBe(false);
  expect(takesFromOthers(splitNow, "anna", 3, splitNow.leftoverShare)).toBe(true);
  expect(takesFromOthers(splitOf(newTable(["anna"]), goals)!, "anna", 1)).toBe(false);
});

describe("a dish that is cooked already", () => {
  /** Three servings for two. */
  const three = table(["anna", "beat"], { cooked: 3, inPot: 3 });

  test("stays as much, whoever eats", () => {
    expect(toggleEater(three, "beat")).toMatchObject({ eaters: ["anna"], cooked: 3 });
    expect(leftoverOf(toggleEater(table(["anna", "beat", "mia"], { inPot: 3 }), "beat"), hidden)).toBe(3333);
    expect(toggleEater(three, "mia").cooked).toBe(3);
    expect(invite(three, 5).cooked).toBe(3);
    const byHand = toggleEater(movePortion(three, "anna", 1, goals), "beat");
    expect(byHand).toMatchObject({ cooked: 3, byHand: { leftoverShare: expect.any(Number) } });
    expect(divideAutomatically(invite(byHand, 7)).cooked).toBe(3);
  });

  test("is shared by whoever joins, without what is planned for another day", () => {
    const planned = { share: 3333, cooked: 3 };
    const crowded = invite(toggleEater({ ...three, planned }, "mia"), 1);
    expect(crowded.cooked).toBe(3);
    expect(leftoverOf(crowded, hidden)).toBe(3333);
    const split = automaticSplit(crowded, goals)!;
    expect(split.leftoverShare).toBe(3333);
    expect(Object.values(split.shares).reduce((sum, share) => sum + share, split.guestShare)).toBe(6667);
  });

  test("whose amount somebody corrects has enough for everybody from then on", () => {
    const more = cook(three, 4);
    expect(toggleEater(more, "beat").cooked).toBe(4);
    const planned = { share: 6667, cooked: 3 };
    expect(invite(cook({ ...three, planned }, 5), 3).cooked).toBe(7);
  });
});

describe("a dish that was eaten", () => {
  const split = { shares: { anna: 3000, beat: 7000 }, guestShare: 0, leftoverShare: 0 };
  const eaten = table(["anna", "beat"], { inPot: 2, isEaten: true, stored: { eaters: ["anna", "beat"], guests: 0, cooked: 2, split } });

  test("keeps who ate how much of it relative to the others, whatever the goals are now", () => {
    expect(automaticSplit(cook(eaten, 4), goals)).toEqual({ shares: { anna: 1500, beat: 3500 }, guestShare: 0, leftoverShare: 5000 });
    // That tells no goal, so everybody may see it.
    expect(automaticSplit(cook(eaten, 4), hidden)).toEqual(automaticSplit(cook(eaten, 4), goals));
    expect(automaticSplit(cook({ ...eaten, isEaten: false }, 4), goals)!.shares).toEqual({ anna: 2000, beat: 3000 });
  });

  test("is divided anew for other people, or if nobody ate it", () => {
    expect(automaticSplit(cook(toggleEater(eaten, "mia"), 4), hidden)).toBeNull();
    const ahead = { shares: { anna: 0 }, guestShare: 0, leftoverShare: 10_000 };
    const untouched = table(["anna"], { cooked: 2, isEaten: true, stored: { eaters: ["anna"], guests: 0, cooked: 1, split: ahead } });
    expect(automaticSplit(untouched, goals)!.shares).toEqual({ anna: 5000 });
  });
});
