import { expect, test } from "vitest";
import { newTable, type Table, toggleEater } from "@/app/(app)/plan/table";
import { cookedFor, leastToCook, plannedServings, type Pot } from "@/domain/to-cook";

const pot = (more: Partial<Pot> = {}): Pot => ({ people: 3, planned: 0, cooked: 3, isByHand: false, ...more });

test.each<[string, Partial<Pot>, Pick<Pot, "people" | "planned">, number]>([
  ["one serving for everybody stays that", {}, { people: 2, planned: 0 }, 2],
  ["also with what is planned for another day", { planned: 1.5, cooked: 5 }, { people: 2, planned: 1.5 }, 4],
  ["what the person had of that is not needed either", { planned: 2, cooked: 5 }, { people: 2, planned: 1 }, 3],
  ["somebody has said how much", { cooked: 5 }, { people: 2, planned: 0 }, 5],
  ["also if that was less", { cooked: 2 }, { people: 2, planned: 0 }, 2],
  ["at least one serving, even for nobody", { people: 1, cooked: 1 }, { people: 0, planned: 0 }, 1],
])("%s", (_name, before, after, cooked) => {
  expect(cookedFor(pot(before), after)).toBe(cooked);
});

test("divided by hand, the table can get less than a serving each", () => {
  expect(leastToCook(pot({ planned: 1.5 }))).toBe(5);
  expect(leastToCook(pot({ planned: 1.5, isByHand: true }))).toBe(2);
  expect(leastToCook(pot({ isByHand: true }))).toBe(1);
});

test("the sheet follows it when somebody is taken out", () => {
  const planned = { share: 2000, cooked: 5 };
  for (const cooked of [2, 3, 4, 5, 8]) {
    const table: Table = { ...newTable(["anna", "beat", "mia"]), cooked, planned: cooked === 5 ? planned : undefined };
    const servings = table.planned ? plannedServings(planned.share, planned.cooked) : 0;
    expect(toggleEater(table, "mia").cooked).toBe(cookedFor(pot({ cooked, planned: servings }), { people: 2, planned: servings }));
  }
});
