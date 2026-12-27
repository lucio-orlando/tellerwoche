import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { food } from "@/db/schema/foods";
import { household } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { recipeIngredient } from "@/db/schema/recipes";
import { addDays } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { confirmFoodName, createFood, matchFood, searchFoods, updateFoodPrefs } from "@/server/foods";
import { changeOwnFood, FoodInUseError, getOwnFoods, type OwnFoodView, removeOwnFood } from "@/server/own-foods";
import { deleteMeal, getWeek, saveMeal } from "@/server/plan";
import { archiveRecipe, getRecipe } from "@/server/recipes";
import { recordChange, voidChange } from "@/server/stock";
import { startDatabase, whileLocked } from "./auth-helpers";
import { addItem, activeList, newList, shown } from "./list-helpers";
import { grams, mark, newDish, newHousehold, outcome } from "./plan-helpers";
import { newProduct } from "./scan-helpers";
import { clock } from "./stock-helpers";

const TODAY = "2026-12-30";
const day = (offset: number) => addDays(TODAY, offset);
const TOFU = { kcal: 120, protein: 12, fat: 7, carbs: 2 };
const UNKNOWN = { fibre: null, saturatedFat: null };

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;
let tofu: string;
let shared: string;

beforeAll(async () => {
  database = await startDatabase();
  const [added] = await db.insert(food).values({ sourceId: 1, name: "Reis", section: "vorrat", tracking: "amount", kcal: 350, protein: 7, fat: 1, carbs: 78 }).returning();
  shared = added!.id;
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock(TODAY, "12:00");
  await db.delete(household);
  [home, neighbours] = [await newHousehold("Anna"), await newHousehold("Nora")];
  tofu = await createFood(home, { name: "Räuchertofu", section: "fleisch_fisch", per100g: TOFU });
  return () => void vi.useRealTimers();
});

const own = async () => (await getOwnFoods(home)).find(({ id }) => id === tofu)!;
const change = async (given: Partial<OwnFoodView>) => changeOwnFood(home, { ...(await own()), ...given });
const kcalOn = async (date: string) => (await getWeek(home, date)).days.find((one) => one.date === date)!.totals[0]!.total.macros.kcal;
const eat = (date: string, slot: "mittagessen" | "abendessen" = "abendessen") =>
  saveMeal(home, { type: "food", date, slot, foodId: tofu, gramsByPerson: { [home.personId]: 200 } });

test("only what the household has typed in is there, by name", async () => {
  await createFood(home, { name: "älplerchäs", section: "milch_eier", per100g: TOFU });
  await createFood(neighbours, { name: "Zaubertrank", section: "getraenke", per100g: TOFU });
  await updateFoodPrefs(home, shared, { displayName: "Basmati", regular: true });
  expect(await getOwnFoods(home)).toEqual([
    { id: expect.any(String), version: 1, name: "älplerchäs", section: "milch_eier", per100g: TOFU, extras: UNKNOWN, isProduce: null, isUsed: false },
    { id: tofu, version: 1, name: "Räuchertofu", section: "fleisch_fisch", per100g: TOFU, extras: UNKNOWN, isProduce: null, isUsed: false },
  ]);
});

describe("a correction", () => {
  test("adds fibre and saturated fat, and takes them away again", async () => {
    await change({ extras: { fibre: 1.2, saturatedFat: 1 } });
    expect(await own()).toMatchObject({ version: 2, extras: { fibre: 1.2, saturatedFat: 1 } });
    await expect(change({ extras: { fibre: 1.2, saturatedFat: 7.5 } })).rejects.toThrow(ZodError);
    await change({ extras: UNKNOWN });
    expect(await own()).toMatchObject({ version: 3, extras: UNKNOWN });
  });

  test("says whether it is a vegetable, and shows what was said and not what follows from the section", async () => {
    await change({ section: "gemuese_fruechte" });
    expect(await own()).toMatchObject({ section: "gemuese_fruechte", isProduce: null });
    await change({ isProduce: false });
    expect(await own()).toMatchObject({ isProduce: false });
  });

  test("counts in recipes and planned meals, and leaves what is eaten as it was", async () => {
    const recipe = await newDish(home, [grams(100, tofu)], { servings: 1 });
    await eat(day(1));
    const past = await eat(TODAY);
    await db.update(plannedMeal).set({ date: day(-1) }).where(eq(plannedMeal.id, past));
    const cooked = await eat(TODAY, "mittagessen");
    await mark(home, cooked, "cooked");
    // Nobody has opened the week since yesterday, so that meal is still open.
    await change({ per100g: { ...TOFU, kcal: 160 } });
    expect((await getRecipe(home, recipe)).total.macros.kcal).toBe(160);
    expect(await kcalOn(day(1))).toBe(320);
    expect(await kcalOn(day(-1))).toBe(240);
    expect(await kcalOn(TODAY)).toBe(240);
    expect(await own()).toMatchObject({ version: 2, per100g: { ...TOFU, kcal: 160 } });
  });

  test("gives the food another name, by which it is found from then on", async () => {
    await updateFoodPrefs(home, tofu, { displayName: "Tofu alt", section: "vorrat" });
    await confirmFoodName(home, "Rauchtofu vom Markt", tofu);
    await change({ name: " Seitan ", section: "milch_eier" });
    expect(await own()).toMatchObject({ name: "Seitan", section: "milch_eier" });
    expect(await matchFood(home, "Seitan")).toEqual({ foodId: tofu, confidence: "exact" });
    expect(await searchFoods(home, "Seitan")).toMatchObject([{ id: tofu, name: "Seitan" }]);
    // Whoever writes that now means something else, also if somebody has once said on a line what it means.
    expect(await matchFood(home, "Räuchertofu")).toBeNull();
    expect(await matchFood(home, "Rauchtofu vom Markt")).toBeNull();
  });

  test("keeps what somebody has said about a line as long as it has its name, and for every other food", async () => {
    const tempeh = await createFood(home, { name: "Tempeh", section: "vorrat", per100g: TOFU });
    await confirmFoodName(home, "Rauchtofu vom Markt", tofu);
    await confirmFoodName(home, "Sojabohnenkuchen", tempeh);
    await change({ per100g: { ...TOFU, kcal: 160 } });
    expect(await matchFood(home, "Rauchtofu vom Markt")).toEqual({ foodId: tofu, confidence: "confirmed" });
    await change({ name: "Seitan" });
    expect(await matchFood(home, "Rauchtofu vom Markt")).toBeNull();
    expect(await matchFood(home, "Sojabohnenkuchen")).toEqual({ foodId: tempeh, confidence: "confirmed" });
  });

  test("shows on the shopping list", async () => {
    await eat(day(1));
    await newList(home, day(4));
    await change({ name: "Seidentofu", section: "tiefkuehl" });
    expect((await shown(home)).items).toMatchObject([{ text: "Seidentofu", section: "tiefkuehl", grams: 200 }]);
  });

  test("does not overwrite what somebody else has corrected meanwhile", async () => {
    const seen = await own();
    await change({ name: "Seitan" });
    await expect(changeOwnFood(home, { ...seen, name: "Tempeh" })).rejects.toThrow(ConflictError);
    expect(await own()).toMatchObject({ name: "Seitan", version: 2 });
    // At the same moment, one of the two wins.
    const now = await own();
    const both = await Promise.all(["Tempeh", "Lupine"].map((name) => outcome(changeOwnFood(home, { ...now, name }))));
    expect(both.filter((answer) => answer === "done")).toHaveLength(1);
    expect(both.filter((answer) => answer instanceof ConflictError)).toHaveLength(1);
  });

  test("needs a name and possible values", async () => {
    await expect(change({ name: " " })).rejects.toThrow(ZodError);
    await expect(change({ per100g: { ...TOFU, kcal: 1200 } })).rejects.toMatchObject({ issues: [{ path: ["per100g", "kcal"] }] });
    await expect(change({ per100g: { ...TOFU, protein: 95 } })).rejects.toMatchObject({ issues: [{ path: ["per100g"] }] });
    expect(await own()).toMatchObject({ version: 1 });
  });

  test("is for foods of the household alone", async () => {
    const theirs = await createFood(neighbours, { name: "Zaubertrank", section: "getraenke", per100g: TOFU });
    for (const id of [shared, theirs, crypto.randomUUID()]) {
      await expect(change({ id })).rejects.toThrow(NotFoundError);
      await expect(removeOwnFood(home, id)).rejects.toThrow(NotFoundError);
    }
  });
});

describe("a food is removed", () => {
  const uses: Record<string, () => Promise<unknown>> = {
    "a recipe": () => newDish(home, [grams(100, tofu)]),
    "an archived recipe": async () => archiveRecipe(home, await newDish(home, [grams(100, tofu)])),
    "a meal": () => eat(day(1)),
    "a product": () => newProduct(home, tofu, 200),
    "the stock": () => recordChange(home, { reason: "check", foodId: tofu, grams: 100 }),
    "what was undone in the stock": async () => voidChange(home, await recordChange(home, { reason: "check", foodId: tofu, grams: 100 })),
    "a list from before": async () => {
      const meal = await eat(day(1));
      await newList(home, day(1));
      await newList(home, day(2));
      await deleteMeal(home, meal, { version: 1, withLeftovers: false });
    },
  };
  test.each(Object.keys(uses))("not as long as it is used by %s", async (use) => {
    await uses[use]!();
    expect(await own()).toMatchObject({ isUsed: true });
    await expect(removeOwnFood(home, tofu)).rejects.toThrow(FoodInUseError);
    expect(await own()).toBeDefined();
  });

  test("if nothing uses it, with the words that led to it", async () => {
    await newList(home, day(4));
    await addItem(home, (await activeList(home))!.id, "Räuchertofu");
    await confirmFoodName(home, "Tofu", tofu);
    await updateFoodPrefs(home, tofu, { regular: true });
    await removeOwnFood(home, tofu);
    expect(await getOwnFoods(home)).toEqual([]);
    expect(await matchFood(home, "Räuchertofu")).toBeNull();
    expect((await shown(home)).items).toMatchObject([{ text: "Räuchertofu", foodId: null }]);
    await expect(removeOwnFood(home, tofu)).rejects.toThrow(NotFoundError);
  });

  test("not if a recipe takes it at the same moment", async () => {
    const recipe = await newDish(home, []);
    let removing: Promise<unknown> = Promise.resolve();
    await whileLocked(
      sql`insert into recipe_ingredient (household_id, recipe_id, position, original_line, food_id, status, uncertain)
        values (${home.householdId}, ${recipe}, 0, '100 g Tofu', ${tofu}, 'ok', false)`,
      async (waiting) => {
        removing = outcome(removeOwnFood(home, tofu));
        await waiting(1);
      },
    );
    expect(await removing).toBeInstanceOf(FoodInUseError);
    expect(await db.select({ foodId: recipeIngredient.foodId }).from(recipeIngredient)).toEqual([{ foodId: tofu }]);
  });
});
