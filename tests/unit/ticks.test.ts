import { expect, test } from "vitest";
import { chosenNow, dayState, tick, type Ticks } from "@/app/(app)/plan/ticks";
import type { Offer } from "@/domain/taking-over";

const offer = (id: string, more: Partial<Offer> = {}): Offer => ({
  id, date: "2026-12-28", slot: "abendessen", obstacle: null, beside: 0, wasSkipped: false, dishId: null, ...more,
});
const START: Ticks = new Map();
const dish = offer("dish");
const rest = offer("rest", { dishId: "dish" });
const beside = offer("beside", { beside: 1 });
const archived = offer("archived", { obstacle: "archived" });
const idsOf = (meals: Offer[], ticks: Ticks) => [...chosenNow(meals, ticks)];

test("everything starts ticked but what would stand beside something else", () => {
  expect(idsOf([dish, rest, beside, archived], START)).toEqual(["dish", "rest"]);
  expect(idsOf([dish, beside], tick(START, [beside], true))).toEqual(["dish", "beside"]);
});

test("a leftover goes and comes back with its dish, as it was ticked", () => {
  const without = tick(START, [dish], false);
  expect(idsOf([dish, rest], without)).toEqual([]);
  expect(idsOf([dish, rest], tick(without, [dish], true))).toEqual(["dish", "rest"]);
  const notRest = tick(START, [rest], false);
  expect(idsOf([dish, rest], tick(tick(notRest, [dish], false), [dish], true))).toEqual(["dish"]);
});

test("a day is ticked as a whole, and back", () => {
  const day = [dish, rest, beside, archived];
  const stateOf = (ticks: Ticks) => dayState(day, chosenNow(day, ticks));
  expect(stateOf(START)).toBe("some");
  const all = tick(START, day, true);
  expect(stateOf(all)).toBe("all");
  expect(stateOf(tick(all, day, false))).toBe("none");
  expect(stateOf(tick(tick(all, day, false), day, true))).toBe("all");
});

test("a day counts as ticked if the rest of it depends on another day", () => {
  const chosen = chosenNow([dish, rest, beside], tick(tick(START, [dish], false), [beside], true));
  expect(dayState([rest, beside], chosen)).toBe("all");
  expect(dayState([rest], chosen)).toBe("nothing");
  expect(dayState([archived], chosen)).toBe("nothing");
});

test("a tick that only confirms the start is no decision, so it does not outlive a change of the week", () => {
  const again = tick(tick(START, [dish], false), [dish], true);
  // Meanwhile, somebody else has planned something there.
  expect(idsOf([{ ...dish, beside: 1 }], again)).toEqual([]);
  expect(idsOf([dish], tick(START, [dish], false))).toEqual([]);
});

test("a meal beside another one has to be ticked again if there are more by now", () => {
  const ticks = tick(tick(START, [beside], true), [dish], false);
  expect(idsOf([dish, beside], ticks)).toEqual(["beside"]);
  expect(idsOf([dish, { ...beside, beside: 2 }], ticks)).toEqual([]);
});
