import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import { isOver } from "@/domain/planned";
import type { MemberCtx } from "./ctx";
import { lockFoods } from "./foods";
import { existing } from "./input";
import { type MealInput, mealInput } from "./meal-input";
import { foodsOf, giveBack, markCooked } from "./meal-settling";
import { changeMeal } from "./plan";

/**
 * Changes a meal that may be cooked or skipped already, with the same checks as `saveMeal`. What it has used
 * comes back, and what the corrected meal uses comes off the stock instead. On a past day it counts as
 * cooked afterwards, today only if it did so before, and otherwise it is planned again. The figures of
 * leftovers that are eaten already follow the dish.
 */
export async function correctMeal(ctx: MemberCtx, input: MealInput & { id: string; version: number }): Promise<void> {
  const meal = mealInput.parse(input);
  const based = existing.parse(input);
  await db.transaction(async (tx) => {
    const { id, stored, leftovers } = await changeMeal(tx, ctx, meal, based, { evenIfSettled: true });
    const today = todayInZurich();
    const isCooked = meal.date < today || (meal.date === today && stored!.status === "cooked");
    const eaten = leftovers.filter(({ status }) => status === "cooked").map((leftover) => leftover.id);
    await lockFoods(tx, ctx, await foodsOf(tx, ctx, [id]));
    const since = await giveBack(tx, ctx, id);
    await tx.update(plannedMeal).set({ status: "planned", snapshot: null }).where(inArray(plannedMeal.id, [id, ...eaten]));
    // A check since somebody marked it as cooked has already seen that the food was gone.
    const isSameTime = since !== undefined && meal.date === stored!.date && !isOver(stored!, since);
    await markCooked(tx, ctx, isCooked ? [id, ...eaten] : eaten, isSameTime ? since : new Date());
  });
}
