import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { type Slot, SLOTS } from "@/domain/meal";
import type { MemberCtx } from "./ctx";

/** The meal for which a recipe is planned next. */
export type NextDay = { date: string; slot: Slot; mealId: string };

/**
 * When each of these recipes is cooked next, from `today` on. What is cooked or skipped is no plan any more, and what is
 * left of a dish is a meal of its own. A recipe that nobody has planned is not in the answer.
 */
export async function nextDays(ctx: MemberCtx, recipeIds: string[], today: string): Promise<Map<string, NextDay>> {
  if (recipeIds.length === 0) return new Map();
  const meals = await db
    .select({ recipeId: plannedMeal.recipeId, date: plannedMeal.date, slot: plannedMeal.slot, mealId: plannedMeal.id })
    .from(plannedMeal)
    .where(
      and(
        eq(plannedMeal.householdId, ctx.householdId), eq(plannedMeal.type, "recipe"), eq(plannedMeal.status, "planned"),
        gte(plannedMeal.date, today), inArray(plannedMeal.recipeId, recipeIds),
      ),
    )
    .orderBy(asc(plannedMeal.date), asc(plannedMeal.createdAt), asc(plannedMeal.id));
  const inOrder = meals.sort((a, b) => (a.date === b.date ? SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) : 0));
  const next = new Map<string, NextDay>();
  for (const { recipeId, ...meal } of inOrder) if (recipeId && !next.has(recipeId)) next.set(recipeId, meal);
  return next;
}
