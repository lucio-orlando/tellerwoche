import { expect, test } from "vitest";
import {
  automaticSplit, cook, invite, leftoverOf, movePortion, newTable, type Table, toggleEater,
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

test("planned leftovers stay, whatever is changed by hand", () => {
  const split = { shares: { anna: 5000 }, guestShare: 0, leftoverShare: 5000 };
  const now = table(["anna"], { cooked: 2, reserved: 4000, stored: { eaters: ["anna"], guests: 0, cooked: 2, split } });
  expect(movePortion(now, "anna", 1, goals).byHand!.shares.anna).toBe(6000);
  expect(cook(movePortion(now, "anna", 1, goals), 1).byHand!.leftoverShare).toBe(4000);
});
