import { readFile } from "node:fs/promises";
import { sql } from "drizzle-orm";
import { vi } from "vitest";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import { seedFoods } from "@/db/seed-foods";
import { addDays, timeInZurich, todayInZurich } from "@/domain/dates";
import type { Section, Tracking } from "@/domain/food";
import { SPARE } from "@/domain/shop-amount";
import type { MemberCtx } from "@/server/ctx";
import { updateFoodPrefs } from "@/server/foods";
import { checkAmount, checkState, getPantry } from "@/server/pantry";
import { saveMeal } from "@/server/plan";
import { handleScan, linkProduct } from "@/server/products";
import { answerQuickCheck, type Question } from "@/server/quick-check";
import { createRecipe, type NewLine } from "@/server/recipes";
import { getActiveList, type ListItem } from "@/server/shopping";
import { applyItemOp } from "@/server/shopping-ops";
import { newHousehold } from "../integration/plan-helpers";
import { newCode } from "../integration/scan-helpers";
import { seeded } from "../unit/seeded";
import { BESIDE, COOKBOOK, DINNERS, FRESH_DAYS, PACKS, REGULAR } from "./kitchen";

type Food = { id: string; name: string; section: Section; tracking: Tracking; piece: number | null };
type Meal = { date: string; needs: [name: string, grams: number][]; isEaten: boolean };
export type Need = { food: Food; grams: number; there: number };

export const now = (date: string, time: string) => vi.setSystemTime(timeInZurich(date, time));

/**
 * Three people who plan, shop, cook and eat through the real functions of the server. `kitchen` is what is
 * truly at home, which the app only hears of when somebody ticks, scans or answers.
 */
export async function moveIn(seed: number) {
  const random = seeded(seed);
  const chance = (p: number) => random() < p;
  const shuffled = <T>(all: readonly T[]) => all.map((one) => ({ one, at: random() })).sort((a, b) => a.at - b.at).map(({ one }) => one);

  const foods = await readFoods();
  const byId = new Map([...foods.values()].map((food) => [food.id, food]));
  const kitchen = new Map<string, { grams: number; boughtAt: number }>();
  const have = (name: string) => kitchen.get(name)?.grams ?? 0;
  const codes = new Map<string, string>();
  let meals: Meal[] = [];

  const ctx: MemberCtx = await newHousehold("Anna");
  const others = await db
    .insert(person)
    .values(["Beat", "Mia"].map((name) => ({ householdId: ctx.householdId, name, goalKcal: 1800, goalsVisible: true })))
    .returning();
  const people = [ctx.personId, ...others.map(({ id }) => id)];
  const recipes = await writeRecipes(ctx, foods);
  for (const name of REGULAR) await updateFoodPrefs(ctx, foods.get(name)!.id, { regular: true });

  /** Seven dinners less a few, two breakfasts and a banana. */
  async function planWeek(monday: string) {
    const cook = async (weekday: number, slot: "abendessen" | "fruehstueck", name: string, eaters: string[]) => {
      const date = addDays(monday, weekday);
      await saveMeal(ctx, { date, slot, type: "recipe", recipeId: recipes.get(name)!, servingsToCook: eaters.length, eaters, guests: 0 });
      const { servings, grams } = COOKBOOK[name]!;
      meals.push({ date, needs: Object.entries(grams).map(([food, all]) => [food, (all * eaters.length) / servings]), isEaten: false });
    };
    for (const [weekday, name] of shuffled(DINNERS).slice(0, 7).entries()) {
      if (!chance(0.1)) await cook(weekday, "abendessen", name, chance(0.15) ? people.slice(0, 2) : people);
    }
    for (const weekday of [2, 5]) await cook(weekday, "fruehstueck", "muesli", people.slice(0, 2));
    const date = addDays(monday, 3);
    await saveMeal(ctx, { date, slot: "snack", type: "food", foodId: foods.get("Banane")!.id, gramsByPerson: { [people[1]!]: 120 } });
    meals.push({ date, needs: [["Banane", 120]], isEaten: false });
  }

  /** What the plan truly needs up to this day, and how much of it is truly there. */
  function needs(until: string): Need[] {
    const all = new Map<string, number>();
    for (const meal of meals.filter(({ date, isEaten }) => !isEaten && date <= until)) {
      for (const [name, grams] of meal.needs) all.set(name, (all.get(name) ?? 0) + grams);
    }
    return [...all].map(([name, grams]) => ({ food: foods.get(name)!, grams, there: have(name) }));
  }

  /** Looks at home and says what is there. */
  async function answer({ foodId, tracking, enough }: Question, until: string) {
    const { name, piece } = byId.get(foodId)!;
    const there = have(name);
    const need = needs(until).find(({ food }) => food.id === foodId)?.grams ?? 0;
    if (tracking === "amount") {
      const isEnough = there >= (enough ?? need) * 0.98;
      const some = there >= 5 ? ({ kind: "some", grams: Math.round(there) } as const) : ({ kind: "none" } as const);
      return answerQuickCheck(ctx, foodId, isEnough ? { kind: "enough", grams: enough } : some);
    }
    const isEnough = there >= Math.max(need, (PACKS[name] ?? piece ?? 200) * 0.4);
    return answerQuickCheck(ctx, foodId, isEnough ? { kind: "enough", grams: null } : { kind: there > Math.max(20, need * 0.2) ? "some" : "none" });
  }

  const tick = (rows: ListItem[], state: "bought" | "have") =>
    applyItemOp(ctx, {
      opId: crypto.randomUUID(), at: new Date().toISOString(), kind: "set_state", itemIds: rows.map(({ id }) => id), state, grams: rows[0]!.grams, isAssumed: true,
    });

  /** Ticks the list and scans most packages two hours later, at home. Now and then something is sold out. */
  async function shop(until: string) {
    const packages: string[] = [];
    const { items } = (await getActiveList(ctx))!;
    for (const rows of Map.groupBy(items.filter(({ state }) => state === "needed"), ({ row }) => row).values()) {
      const [{ foodId, grams }] = rows as [ListItem];
      const food = foodId ? byId.get(foodId) : undefined;
      const need = food ? (needs(until).find((one) => one.food === food)?.grams ?? 0) : 0;
      if (food && need > 0 && have(food.name) >= need && chance(0.8)) await tick(rows, "have");
      else if (!food || !chance(0.04)) {
        if (food) {
          const bought = carried(food, grams ?? Math.max(1, need - have(food.name)));
          kitchen.set(food.name, { grams: have(food.name) + bought, boughtAt: Date.now() });
          if (PACKS[food.name] && chance(0.6)) for (let i = 0; i < bought / PACKS[food.name]!; i++) packages.push(food.name);
        }
        await tick(rows, "bought");
      }
    }
    vi.setSystemTime(new Date(Date.now() + 2 * 3_600_000));
    for (const name of packages) await scan(name);
  }

  async function scan(name: string) {
    const opId = crypto.randomUUID();
    const barcode = codes.get(name);
    if (barcode) return handleScan(ctx, { opId, barcode });
    codes.set(name, newCode());
    return linkProduct(ctx, { opId, barcode: codes.get(name)!, name, grams: PACKS[name]!, food: { id: foods.get(name)!.id } });
  }

  /** The meals of the day are eaten, and bread and milk beside them. What is fresh does not last. */
  function eat(date: string) {
    const use = (name: string, grams: number) => kitchen.set(name, { boughtAt: 0, ...kitchen.get(name), grams: Math.max(0, have(name) - grams) });
    for (const meal of meals.filter((one) => one.date === date)) {
      meal.isEaten = true;
      for (const [name, grams] of meal.needs) use(name, grams);
    }
    for (const [name, perWeek] of Object.entries(BESIDE)) use(name, perWeek / 7);
    for (const [name, { boughtAt }] of kitchen) {
      const isFresh = ["gemuese_fruechte", "fleisch_fisch", "brot"].includes(foods.get(name)!.section) && !PACKS[name];
      if (isFresh && Date.now() - boughtAt > FRESH_DAYS * 86_400_000) use(name, Infinity);
    }
    meals = meals.filter((meal) => meal.date >= todayInZurich());
  }

  /** Goes through a few shelves and says what is there. */
  async function lookAtShelves() {
    for (const { id, tracking, grams, confirmedAt: seenAt } of shuffled(await getPantry(ctx)).slice(0, 6)) {
      const there = Math.round(have(byId.get(id)!.name));
      if (tracking === "amount") await checkAmount(ctx, { foodId: id, grams: there, seen: grams, seenAt });
      else await checkState(ctx, { foodId: id, state: there > 50 ? "have" : "out", seenAt });
    }
  }

  return { ctx, have, planWeek, needs, answer, shop, eat, lookAtShelves };
}

/** What somebody takes home who needs so much: whole packs, whole pieces, or what the scales give. */
function carried({ name, piece }: Food, grams: number): number {
  const pack = PACKS[name];
  const unit = pack ?? piece ?? 50;
  return Math.max(1, Math.ceil(grams / unit - (piece && !pack ? SPARE : 0.02))) * unit;
}

async function readFoods(): Promise<Map<string, Food>> {
  await seedFoods(JSON.parse(await readFile("data/foods.json", "utf8")));
  const names = new Set([...Object.values(COOKBOOK).flatMap(({ grams }) => Object.keys(grams)), ...Object.keys(BESIDE)]);
  const rows = await db.execute<Food>(sql`
    select food.id, food.name, food.section, food.tracking, portion.grams as piece
    from food left join food_portion portion on portion.food_id = food.id and portion.household_id is null and portion.unit = 'stueck'
    where food.household_id is null and food.name in ${[...names]}`);
  const foods = new Map(rows.map((row) => [row.name, { ...row, piece: row.piece === null ? null : Number(row.piece) }]));
  for (const name of names) if (!foods.has(name)) throw new Error(`No food is called ${name}`);
  return foods;
}

async function writeRecipes(ctx: MemberCtx, foods: ReadonlyMap<string, Food>): Promise<Map<string, string>> {
  const LINE = { quantity: null, unit: null, foodWord: null, foodId: null, note: null, uncertain: false } as const;
  const recipes = new Map<string, string>();
  for (const [name, { title, servings, grams, unread = [], taste = [] }] of Object.entries(COOKBOOK)) {
    const lines: NewLine[] = [
      ...Object.entries(grams).map(([food, amount]): NewLine => ({
        ...LINE, originalLine: `${amount} g ${food}`, quantity: { min: amount, max: amount }, unit: "g", foodWord: food, foodId: foods.get(food)!.id, status: "ok",
      })),
      ...unread.map((originalLine): NewLine => ({ ...LINE, originalLine, status: "unresolved" })),
      ...taste.map((originalLine): NewLine => ({ ...LINE, originalLine, status: "to_taste" })),
    ];
    recipes.set(name, await createRecipe(ctx, { title, servings, servingsText: null, steps: [], sourceUrl: null, imageId: null }, lines));
  }
  return recipes;
}
