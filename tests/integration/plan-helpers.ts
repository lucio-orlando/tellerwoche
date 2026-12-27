import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import type { MealStatus } from "@/domain/meal";
import type { MemberCtx } from "@/server/ctx";
import type { MealInput } from "@/server/meal-input";
import { setMealStatus } from "@/server/meal-status";
import { getWeek, saveMeal } from "@/server/plan";
import type { MealView } from "@/server/planned-meals";
import { createRecipe, type NewLine } from "@/server/recipes";

const NOBODY = "00000000-0000-4000-8000-000000000000";

export async function newHousehold(name = "Anna"): Promise<MemberCtx> {
  const [added] = await db.insert(household).values({ name: "Zuhause" }).returning();
  const ctx: MemberCtx = {
    userId: NOBODY, personId: NOBODY, sessionId: NOBODY, role: "member", locale: null, language: "de-CH", householdId: added!.id,
  };
  return { ...ctx, personId: await newPerson(ctx, name) };
}

/** The goals of new people are visible, unless said otherwise. */
export async function newPerson(ctx: MemberCtx, name: string, goalKcal: number | null = null, goalsVisible = true) {
  const [added] = await db
    .insert(person)
    .values({ householdId: ctx.householdId, name, goalKcal, goalsVisible })
    .returning();
  return added!.id;
}

export const line = (originalLine: string, parts: Partial<NewLine> = {}): NewLine => ({
  originalLine, quantity: null, unit: null, foodWord: null, foodId: null, note: null, status: "ok", uncertain: false, ...parts,
});
export const grams = (amount: number, foodId: string, parts: Partial<NewLine> = {}) =>
  line(`${amount} g`, { quantity: { min: amount, max: amount }, unit: "g", foodId, ...parts });
export const newDish = (ctx: MemberCtx, lines: NewLine[], fields: { title?: string; servings?: number | null } = {}) =>
  createRecipe(
    ctx,
    { title: "Reispfanne", servings: 2, steps: [], servingsText: null, sourceUrl: null, imageId: null, ...fields },
    lines,
  );

type RecipeMeal = Extract<MealInput, { type: "recipe" }>;
type OfType<T extends MealView["type"]> = Extract<MealView, { type: T }>;

export const plan = (ctx: MemberCtx, input: Partial<RecipeMeal> & Pick<RecipeMeal, "date" | "recipeId" | "eaters">) =>
  saveMeal(ctx, { type: "recipe", slot: "abendessen", servingsToCook: Math.max(1, input.eaters.length), guests: 0, ...input });

export async function mealOf<T extends MealView["type"] = "recipe">(
  ctx: MemberCtx, id: string, date: string, _type?: T,
): Promise<OfType<T>> {
  const meals = (await getWeek(ctx, date)).days.flatMap((day) => day.meals);
  const found = meals.find((meal) => meal.id === id);
  if (!found) throw new Error("The meal is not in this week");
  return found as OfType<T>;
}

/** What the database holds, by person. */
export async function sharesOf(mealId: string): Promise<Record<string, number | null>> {
  const rows = await db.select().from(mealShare).where(eq(mealShare.mealId, mealId));
  return Object.fromEntries(rows.map(({ personId, share }) => [personId, share]));
}

/** Marks a meal as somebody does who has just looked at it. */
export async function mark(ctx: MemberCtx, id: string, status: MealStatus, options: { removeLeftovers?: boolean } = {}) {
  const [seen] = await db.select({ version: plannedMeal.version }).from(plannedMeal).where(eq(plannedMeal.id, id));
  return setMealStatus(ctx, id, status, { version: seen?.version ?? 1, removeLeftovers: false, ...options });
}

/** Settles a meal with figures that the test makes up. The app does it with `setMealStatus`. */
export const settle = (id: string, figures: Record<string, unknown> | null, status = "cooked") =>
  db.execute(sql`
    update planned_meal set status = ${status}, snapshot = ${figures && JSON.stringify(figures)}::jsonb,
      cooked_at = case when ${status} = 'cooked' then now() end where id = ${id}`);

export const outcome = (work: Promise<unknown>) =>
  work.then(
    () => "done",
    (error: unknown) => error,
  );
