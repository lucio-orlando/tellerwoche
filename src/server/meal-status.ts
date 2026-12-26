import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { MEAL_STATUSES, type MealStatus } from "@/domain/meal";
import type { MemberCtx } from "./ctx";
import { idInput } from "./ids";
import { giveBack, markCooked } from "./meal-settling";
import { splitAutomatic } from "./meal-shares";
import { deleteLeftovers, lockWithSource } from "./plan";

const statusInput = z.object({ id: idInput, status: z.enum(MEAL_STATUSES), removeLeftovers: z.boolean() });

/**
 * Says that a meal was cooked or skipped, or that it is only planned again. The same status twice changes
 * nothing. Of a dish that was not cooked nothing is left, so its leftovers have to go, also those that were
 * marked as eaten: without `removeLeftovers`, skipping it throws a `HasLeftoversError`. A meal of a past day
 * that is planned again counts as cooked as soon as somebody reads the week.
 */
export async function setMealStatus(
  ctx: MemberCtx,
  mealId: string,
  status: MealStatus,
  { removeLeftovers }: { removeLeftovers: boolean } = { removeLeftovers: false },
): Promise<void> {
  const wanted = statusInput.parse({ id: mealId, status, removeLeftovers });
  await db.transaction(async (tx) => {
    const { meal, sources } = await lockWithSource(tx, ctx, wanted.id);
    if (meal.status === wanted.status) return;
    if (wanted.status === "skipped") await deleteLeftovers(tx, meal.id, { isWanted: wanted.removeLeftovers });
    // Whatever it becomes, it first follows the goals and leftovers of today, like a meal that is planned.
    await splitAutomatic(tx, [...sources, { ...meal, status: "planned" }]);
    if (wanted.status === "cooked") return markCooked(tx, ctx, [meal.id]);
    if (meal.status === "cooked") await giveBack(tx, ctx, meal.id);
    await tx.update(plannedMeal).set({ status: wanted.status, snapshot: null, cookedAt: null }).where(eq(plannedMeal.id, meal.id));
  });
}
