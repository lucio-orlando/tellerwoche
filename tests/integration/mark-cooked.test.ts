import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { lookAgainAction, markCookedAction } from "@/app/(cooking)/actions";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { deleteMeal, saveMeal } from "@/server/plan";
import { emptyDatabase, formOf, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";
import { newDish, newHousehold, plan } from "./plan-helpers";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const today = todayInZurich();
let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());

let browser: Browser;
let home: MemberCtx;
let recipeId: string;
let id: string;
beforeEach(async () => {
  await emptyDatabase();
  vi.mocked(refresh).mockClear();
  browser = new Browser();
  home = await setupAdmin(browser);
  recipeId = await newDish(home, []);
  id = await plan(home, { date: today, recipeId, eaters: [home.personId] });
});

const press = (fields: Record<string, string> = {}) => browser.run(() => markCookedAction({}, formOf({ id, version: "1", ...fields })));
const statusOf = async (mealId: string) => (await db.select().from(plannedMeal).where(eq(plannedMeal.id, mealId)))[0]?.status;

test("marks the meal as it was seen, and shows it so", async () => {
  expect(await press()).toEqual({ success: "saved", usedStock: false });
  expect(await statusOf(id)).toBe("cooked");
  expect(refresh).toHaveBeenCalledOnce();
  // Somebody else was faster, which is just as well.
  expect(await press()).toMatchObject({ success: "saved" });
});

test("does not mark what somebody else has changed, and shows what it is now", async () => {
  await plan(home, { id, version: 1, date: today, recipeId, eaters: [home.personId], servingsToCook: 3 });
  expect(await press()).toEqual({ error: "mealChanged" });
  expect(await statusOf(id)).toBe("planned");
  expect(refresh).toHaveBeenCalledOnce();
});

test("leaves the page as it is when the meal is gone or no dish any more", async () => {
  await saveMeal(home, { id, version: 1, type: "note", date: today, slot: "abendessen", text: "Pizzeria", eaters: [home.personId] });
  expect(await press()).toEqual({ error: "mealGone" });
  expect(await statusOf(id)).toBe("planned");
  await deleteMeal(home, id, { version: 2, withLeftovers: false });
  expect(await press()).toEqual({ error: "mealGone" });
  expect(refresh).not.toHaveBeenCalled();
});

test("knows nothing of the meals of another household, or of nonsense", async () => {
  const others = await newHousehold("Zoe");
  const theirs = await plan(others, { date: today, recipeId: await newDish(others, []), eaters: [others.personId] });
  expect(await press({ id: theirs })).toEqual({ error: "mealGone" });
  expect(await statusOf(theirs)).toBe("planned");
  const wrong: Record<string, string>[] = [{ id: "nonsense" }, { version: "" }, { version: "x" }];
  for (const fields of wrong) expect((await press(fields)).error).toBeDefined();
  expect(await statusOf(id)).toBe("planned");
});

test("whoever comes back sees the meal as it is now, unless there is nothing left to show", async () => {
  const look = (mealId?: string) => browser.run(() => lookAgainAction(mealId));
  expect(await look(id)).toEqual({ isGone: false });
  // A recipe that is cooked without a meal.
  expect(await look()).toEqual({ isGone: false });
  expect(refresh).toHaveBeenCalledTimes(2);
  await deleteMeal(home, id, { version: 1, withLeftovers: false });
  expect(await look(id)).toEqual({ isGone: true });
  expect(await look("nonsense")).toEqual({ isGone: true });
  expect(refresh).toHaveBeenCalledTimes(2);
});
