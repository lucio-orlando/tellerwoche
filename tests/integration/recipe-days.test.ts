import { PostgresJsPreparedQuery } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { addDays } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { saveMeal } from "@/server/plan";
import { nextDays } from "@/server/recipe-days";
import { startDatabase } from "./auth-helpers";
import { newDish, newHousehold, plan, settle } from "./plan-helpers";

// A Wednesday.
const TODAY = "2026-12-30";
const day = (offset: number) => addDays(TODAY, offset);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let soup: string;
let curry: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  [soup, curry] = [await newDish(home, [], { title: "Suppe" }), await newDish(home, [], { title: "Curry" })];
  return () => void vi.useRealTimers();
});

type Slot = Parameters<typeof plan>[1]["slot"];
const cook = (recipeId: string, offset: number, slot: Slot = "abendessen") =>
  plan(home, { recipeId, date: day(offset), slot, eaters: [home.personId] });
const next = (...ids: string[]) => nextDays(home, ids, TODAY);

test("the nearest day from today on counts, for each recipe on its own", async () => {
  await cook(soup, -1);
  await cook(soup, 9);
  const nearest = await cook(soup, 2);
  const today = await cook(curry, 0);
  await cook(curry, 1);
  expect(await next(soup, curry)).toEqual(
    new Map([
      [soup, { date: day(2), slot: "abendessen", mealId: nearest }],
      [curry, { date: TODAY, slot: "abendessen", mealId: today }],
    ]),
  );
});

test("yesterday does not count, and a recipe without a day is left out", async () => {
  await cook(soup, -1);
  expect(await next(soup, curry)).toEqual(new Map());
});

test("on the same day, the meals follow the order of the day, not that of the letters", async () => {
  await cook(soup, 1, "abendessen");
  await cook(soup, 1, "snack");
  const breakfast = await cook(soup, 1, "fruehstueck");
  await cook(soup, 1, "mittagessen");
  expect((await next(soup)).get(soup)).toEqual({ date: day(1), slot: "fruehstueck", mealId: breakfast });
  await settle(breakfast, null, "skipped");
  expect((await next(soup)).get(soup)?.slot).toBe("mittagessen");
});

test("what is cooked or skipped is no plan any more", async () => {
  await settle(await cook(soup, 0), {});
  await settle(await cook(soup, 1), null, "skipped");
  expect(await next(soup)).toEqual(new Map());
  const later = await cook(soup, 3);
  expect((await next(soup)).get(soup)?.mealId).toBe(later);
});

test("what is left of a dish does not count", async () => {
  const dish = await plan(home, { recipeId: soup, date: day(0), eaters: [home.personId], servingsToCook: 2 });
  await saveMeal(home, { type: "leftover", date: day(1), slot: "mittagessen", sourceMealId: dish, shares: { [home.personId]: 1000 } });
  await settle(dish, {});
  expect(await next(soup)).toEqual(new Map());
});

test("nobody sees the plan of another household", async () => {
  await cook(soup, 0);
  expect(await nextDays(neighbours, [soup], TODAY)).toEqual(new Map());
});

test("without recipes, nothing is asked", async () => {
  const ask = vi.spyOn(PostgresJsPreparedQuery.prototype, "execute");
  try {
    expect(await next()).toEqual(new Map());
    expect(ask).not.toHaveBeenCalled();
    // The spy does see questions.
    await next(soup);
    expect(ask).toHaveBeenCalled();
  } finally {
    ask.mockRestore();
  }
});
