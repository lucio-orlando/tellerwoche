import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { findMeal, hasRecipes, leftoversToPlan, recipeToPlan, suggestRecipes, whatIsGone } from "@/server/meal-choices";
import { saveMeal } from "@/server/plan";
import { archiveRecipe } from "@/server/recipes";
import { startDatabase } from "./auth-helpers";
import { grams, line, newDish, newHousehold, newPerson, plan, settle } from "./plan-helpers";

// A Wednesday.
const TODAY = "2026-12-30";
const day = (offset: number) => addDays(TODAY, offset);

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let anna: string;
let beat: string;
let rice: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  anna = home.personId;
  beat = await newPerson(home, "Beat", 3000);
  rice = await createFood(home, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
  return () => void vi.useRealTimers();
});

/** A recipe from so many days ago. */
async function oldDish(title: string, daysAgo: number, servings: number | null = 2) {
  const id = await newDish(home, [grams(200, rice)], { title, servings });
  await db.update(recipe).set({ createdAt: new Date(`${day(-daysAgo)}T12:00:00Z`) }).where(eq(recipe.id, id));
  return id;
}

const titles = async (search?: string) => (await suggestRecipes(home, search)).map(({ title }) => title);

test("recipes that are new or planned often and lately come first", async () => {
  const [often, once, , long] = [
    await oldDish("Oft", 200), await oldDish("Einmal", 200), await oldDish("Neu", 1), await oldDish("Vor langer Zeit", 200),
  ];
  await oldDish("Nie", 100);
  for (const offset of [-40, -20, -5]) await plan(home, { recipeId: often, date: day(offset), eaters: [anna] });
  await plan(home, { recipeId: once, date: day(-35), eaters: [anna] });
  for (const offset of [-300, -301, -302]) await plan(home, { recipeId: long, date: day(offset), eaters: [anna] });
  expect(await titles()).toEqual(["Oft", "Neu", "Einmal", "Nie", "Vor langer Zeit"]);
  expect(await titles("EIN")).toEqual(["Einmal"]);
  expect(await titles("nichts")).toEqual([]);
});

test("a meal far in the future counts like one of today", async () => {
  const [soon, late] = [await oldDish("Bald", 300), await oldDish("Spät", 300)];
  await plan(home, { recipeId: late, date: day(300), eaters: [anna] });
  for (const offset of [1, 2]) await plan(home, { recipeId: soon, date: day(offset), eaters: [anna] });
  expect(await titles()).toEqual(["Bald", "Spät"]);
});

test("a recipe says what a serving has, and what is not known about it", async () => {
  await newDish(home, [grams(200, rice, { uncertain: true }), line("Zauberpulver", { status: "unresolved" })], { servings: 2 });
  expect(await suggestRecipes(home)).toEqual([
    { id: expect.any(String), title: "Reispfanne", imageId: null, servings: 2, kcalPerServing: 350, missing: 1, uncertain: 1 },
  ]);
});

test("a recipe without servings is shown, an archived one or one of other people is not", async () => {
  await oldDish("Ohne Portionen", 1, null);
  await archiveRecipe(home, await oldDish("Weg", 1));
  await newDish(neighbours, []);
  expect(await suggestRecipes(home)).toMatchObject([{ title: "Ohne Portionen", servings: null, kcalPerServing: null }]);
  expect(await hasRecipes(home)).toBe(true);
  await archiveRecipe(home, (await suggestRecipes(home))[0]!.id);
  expect(await hasRecipes(home)).toBe(false);
  expect(await hasRecipes(neighbours)).toBe(true);
});

test("offers what is left over of dishes of the last week, the latest first", async () => {
  const recipeId = await oldDish("Reispfanne", 1);
  const cook = (offset: number, servingsToCook: number) =>
    plan(home, { recipeId, date: day(offset), eaters: [anna], servingsToCook });
  const monday = await cook(-2, 4);
  const today = await cook(0, 2);
  await cook(-1, 1);
  await cook(-10, 4);
  await cook(2, 4);
  const skipped = await cook(-3, 4);
  await settle(skipped, null, "skipped");
  await saveMeal(home, { type: "leftover", date: day(1), slot: "mittagessen", sourceMealId: monday, shares: { [anna]: 2500 } });

  expect(await leftoversToPlan(home, day(1))).toEqual([
    {
      mealId: today, date: day(0), title: "Reispfanne", imageId: null, kcalPerServing: 350, servingsToCook: 2, missing: 0,
      uncertain: 0, shares: { [anna]: 5000 }, available: 5000,
    },
    expect.objectContaining({ mealId: monday, date: day(-2), available: 5000 }),
  ]);
  expect((await leftoversToPlan(home, day(-2))).map(({ mealId }) => mealId)).toEqual([monday]);
  expect(await leftoversToPlan(neighbours, day(1))).toEqual([]);
});

test("finds one meal wherever it is, but not for others", async () => {
  const id = await plan(home, { recipeId: await oldDish("Reispfanne", 1), date: day(90), eaters: [anna] });
  expect(await findMeal(home, id)).toMatchObject({ id, version: 1, date: day(90), title: "Reispfanne" });
  expect(await findMeal(neighbours, id)).toBeUndefined();
});

test("says what is gone when a meal cannot be saved", async () => {
  const recipeId = await oldDish("Reispfanne", 1);
  const dish = await plan(home, { recipeId, date: day(1), eaters: [anna], servingsToCook: 2 });
  const place = { date: day(2), slot: "abendessen" as const };
  const rest = { ...place, type: "leftover" as const, sourceMealId: dish, shares: { [anna]: 5000 } };
  expect(await whatIsGone(home, rest)).toBe("notFound");
  await db.delete(plannedMeal);
  expect(await whatIsGone(home, rest)).toBe("dishGone");
  const note = { ...place, type: "note" as const, text: "Fondue", eaters: [anna, beat] };
  expect(await whatIsGone(home, note)).toBe("notFound");
  await db.update(person).set({ removedAt: new Date() }).where(eq(person.id, beat));
  expect(await whatIsGone(home, note)).toBe("eaterGone");
});

describe("a recipe that somebody plans from its own page", () => {
  const at = (time: string) => vi.setSystemTime(new Date(`${TODAY}T${time}+01:00`));
  const dinner = (date: string, more: Partial<Parameters<typeof plan>[1]> = {}) => plan(home, { date, slot: "abendessen", recipeId: other, eaters: [anna], ...more });
  let other: string;
  beforeEach(async () => {
    other = await oldDish("Anderes", 1);
  });

  test("comes on the first day from today without a dinner, also in the next week", async () => {
    const id = await oldDish("Neu", 1);
    expect(await recipeToPlan(home, id)).toEqual({
      date: TODAY, slot: "abendessen",
      recipe: { id, title: "Neu", imageId: null, servings: 2, kcalPerServing: 350, missing: 0, uncertain: 0 },
    });
    await dinner(TODAY);
    // A lunch leaves the evening free.
    await dinner(day(1), { slot: "mittagessen" });
    expect(await recipeToPlan(home, id)).toMatchObject({ date: day(1) });
    for (const offset of [1, 2, 3, 4]) await dinner(day(offset));
    expect(await recipeToPlan(home, id)).toMatchObject({ date: day(5) });
    // What was skipped does not take the evening.
    await settle(await dinner(day(5)), null, "skipped");
    expect(await recipeToPlan(home, id)).toMatchObject({ date: day(5) });
    for (let offset = 5; offset < 14; offset++) await dinner(day(offset));
    expect(await recipeToPlan(home, id)).toMatchObject({ date: TODAY });
  });

  test("comes on the next day once the dinner of today is over", async () => {
    at("20:59:00");
    expect(await recipeToPlan(home, other)).toMatchObject({ date: TODAY });
    at("21:00:00");
    expect(await recipeToPlan(home, other)).toMatchObject({ date: day(1) });
  });

  test("cannot be planned without servings, archived or if there is none", async () => {
    expect(await recipeToPlan(home, await oldDish("Ohne Portionen", 1, null))).toBe("notReady");
    await archiveRecipe(home, other);
    expect(await recipeToPlan(home, other)).toBe("notReady");
    expect(await recipeToPlan(home, await newDish(neighbours, []))).toBeNull();
    expect(await recipeToPlan(home, crypto.randomUUID())).toBeNull();
  });
});
