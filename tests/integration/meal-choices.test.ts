import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { createFood } from "@/server/foods";
import { hasRecipes, leftoversToPlan, plannedLeftovers, suggestRecipes, suggestSplit } from "@/server/meal-choices";
import { saveMeal } from "@/server/plan";
import { archiveRecipe } from "@/server/recipes";
import { startDatabase } from "./auth-helpers";
import { grams, line, newDish, newHousehold, newPerson, plan, settle, sharesOf } from "./plan-helpers";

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

test("names the leftovers of dishes, also those in another week", async () => {
  const recipeId = await oldDish("Reispfanne", 1);
  const dish = await plan(home, { recipeId, date: TODAY, eaters: [anna], servingsToCook: 4 });
  const other = await plan(home, { recipeId, date: TODAY, eaters: [anna], servingsToCook: 4 });
  const eat = (date: string, slot: "mittagessen" | "abendessen") =>
    saveMeal(home, { type: "leftover", date, slot, sourceMealId: dish, shares: { [anna]: 1000 } });
  await eat(day(6), "abendessen");
  await eat(day(1), "abendessen");
  await eat(day(1), "mittagessen");
  expect(await plannedLeftovers(home, [dish, other])).toEqual(
    new Map([[dish, [
      { date: day(1), slot: "mittagessen" }, { date: day(1), slot: "abendessen" }, { date: day(6), slot: "abendessen" },
    ]]]),
  );
  expect(await plannedLeftovers(neighbours, [dish])).toEqual(new Map());
  expect(await plannedLeftovers(home, [])).toEqual(new Map());
});

test("suggests the split that saving will store", async () => {
  const mia = await newPerson(home, "Mia", 1500);
  const recipeId = await oldDish("Reispfanne", 1);
  const table = { eaters: [anna, beat, mia], guests: 1, servingsToCook: 6 };
  const split = await suggestSplit(home, table);
  const id = await plan(home, { recipeId, date: TODAY, ...table });
  expect(split.shares).toEqual(await sharesOf(id));
  const [stored] = await db.select().from(plannedMeal).where(eq(plannedMeal.id, id));
  expect(split).toMatchObject({ guestShare: stored!.guestShare, leftoverShare: stored!.leftoverShare });
});

test("a suggestion leaves over what is planned already", async () => {
  const recipeId = await oldDish("Reispfanne", 1);
  const id = await plan(home, { recipeId, date: TODAY, eaters: [anna], servingsToCook: 2 });
  await saveMeal(home, { type: "leftover", date: day(1), slot: "mittagessen", sourceMealId: id, shares: { [beat]: 4000 } });
  const table = { eaters: [anna, beat], guests: 0, servingsToCook: 2 };
  expect((await suggestSplit(home, table)).leftoverShare).toBe(0);
  expect((await suggestSplit(home, { ...table, mealId: id })).leftoverShare).toBe(4000);
  expect((await suggestSplit(neighbours, { ...table, eaters: [neighbours.personId], mealId: id })).leftoverShare).toBe(5000);
});

test("no suggestion for people of others or for nonsense", async () => {
  await expect(suggestSplit(neighbours, { eaters: [anna], guests: 0, servingsToCook: 1 })).rejects.toThrow(NotFoundError);
  await expect(suggestSplit(home, { eaters: [anna], guests: -1, servingsToCook: 1 })).rejects.toThrow();
  await expect(suggestSplit(home, { eaters: [anna], guests: 0, servingsToCook: 0 })).rejects.toThrow();
});
