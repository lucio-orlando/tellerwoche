import { eq } from "drizzle-orm";
import { plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import { usedAt } from "@/domain/planned";
import type { MemberCtx } from "./ctx";
import { lockFoods } from "./foods";
import { existing } from "./input";
import { type MealInput, mealInput } from "./meal-input";
import { countFrom, foodsOf, giveBack, markCooked, renewFigures } from "./meal-settling";
import { changeMeal, changePlan } from "./plan";

/**
 * Changes a meal that may be cooked or skipped already, with the same checks as `saveMeal`. A cooked meal
 * stays cooked, also one that was cooked ahead, unless it moves to a later day: then it is planned again. On a
 * past day every meal counts as cooked afterwards. If only the day or the slot changes, what it used and what
 * everybody got stays. Otherwise both are calculated with the recipe as it is now, and what was eaten of a
 * dish follows if it becomes another recipe.
 */
export async function correctMeal(ctx: MemberCtx, input: MealInput & { id: string; version: number }): Promise<void> {
  const meal = mealInput.parse(input);
  const based = existing.parse(input);
  await changePlan(ctx, meal, async (tx, people) => {
    const { id, stored, leftovers, isSameDish, isOnlyMoved } = await changeMeal(tx, ctx, meal, based, { people, evenIfSettled: true });
    const { cookedAt } = stored!;
    // Moved to a later day, it is cooked anew. Otherwise a check since then has already seen that the food was gone.
    const since = meal.date <= stored!.date ? cookedAt : null;
    const isCooked = since !== null || meal.date < todayInZurich();
    if (cookedAt && isCooked && isOnlyMoved) {
      const now = since ?? new Date();
      await countFrom(tx, ctx, id, usedAt(meal, now));
      await tx.update(plannedMeal).set({ cookedAt: now }).where(eq(plannedMeal.id, id));
    } else {
      await lockFoods(tx, ctx, await foodsOf(tx, ctx, [id]));
      await giveBack(tx, ctx, id);
      await tx.update(plannedMeal).set({ status: "planned", snapshot: null, cookedAt: null }).where(eq(plannedMeal.id, id));
      if (isCooked) await markCooked(tx, ctx, [id], since ?? new Date());
    }
    if (!isSameDish) await renewFigures(tx, ctx, leftovers.filter(({ status }) => status === "cooked").map((eaten) => eaten.id));
  });
}
