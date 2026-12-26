import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "./ctx";
import { lockFoods } from "./foods";
import { existing } from "./input";
import { type MealInput, mealInput } from "./meal-input";
import { foodsOf, giveBack, markCooked } from "./meal-settling";
import { changeMeal } from "./plan";

/**
 * Changes a meal that may be cooked or skipped already, with the same checks as `saveMeal`. What it has used
 * comes back, and what the corrected meal uses comes off the stock instead. A cooked meal stays cooked, also
 * one that was cooked ahead, unless it moves to a later day: then it is planned again. On a past day every
 * meal counts as cooked afterwards. The figures of leftovers that are eaten already follow the dish.
 */
export async function correctMeal(ctx: MemberCtx, input: MealInput & { id: string; version: number }): Promise<void> {
  const meal = mealInput.parse(input);
  const based = existing.parse(input);
  await db.transaction(async (tx) => {
    const { id, stored, leftovers } = await changeMeal(tx, ctx, meal, based, { evenIfSettled: true });
    // Moved to a later day, it is cooked anew. Otherwise a check since then has already seen that the food was gone.
    const since = meal.date <= stored!.date ? stored!.cookedAt : null;
    const isCooked = since !== null || meal.date < todayInZurich();
    const eaten = leftovers.filter(({ status }) => status === "cooked").map((leftover) => leftover.id);
    await lockFoods(tx, ctx, await foodsOf(tx, ctx, [id]));
    await giveBack(tx, ctx, id);
    await tx.update(plannedMeal).set({ status: "planned", snapshot: null, cookedAt: null }).where(inArray(plannedMeal.id, [id, ...eaten]));
    await markCooked(tx, ctx, isCooked ? [id, ...eaten] : eaten, since ?? new Date());
  });
}
