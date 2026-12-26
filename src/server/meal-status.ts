import { eq } from "drizzle-orm";
import { z } from "zod";
import { plannedMeal } from "@/db/schema/plan";
import { MEAL_STATUSES, type MealStatus } from "@/domain/meal";
import type { MemberCtx } from "./ctx";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { giveBack, markCooked } from "./meal-settling";
import { leaveRemoved } from "./meal-shares";
import { deleteLeftovers, lockWithSource } from "./plan";
import type { MealRow } from "./planned-meals";

const statusInput = z.object({ id: idInput, status: z.enum(MEAL_STATUSES), removeLeftovers: z.boolean() });

/**
 * Says that a meal was cooked or skipped, or that it is only planned again. The same status twice changes
 * nothing. Of a dish that was not cooked nothing is left, so its leftovers have to go, also those that were
 * marked as eaten: without `removeLeftovers`, skipping it throws a `HasLeftoversError`. A meal of a past day
 * that is planned again counts as cooked as soon as somebody reads the week. Whichever status follows, people
 * who were removed meanwhile are taken out of a meal from today on, and one that was only for them goes.
 */
export async function setMealStatus(
  ctx: MemberCtx,
  mealId: string,
  status: MealStatus,
  { removeLeftovers }: { removeLeftovers: boolean } = { removeLeftovers: false },
): Promise<void> {
  const wanted = statusInput.parse({ id: mealId, status, removeLeftovers });
  await changeList(ctx, async (tx) => {
    const { meal, sources } = await lockWithSource(tx, ctx, wanted.id);
    if (meal.status === wanted.status) return;
    if (wanted.status === "skipped") await deleteLeftovers(tx, meal.id, { isWanted: wanted.removeLeftovers });
    if (meal.status === "cooked") await giveBack(tx, ctx, meal.id);
    // One that is cooked gets its status together with its figures, at the end.
    if (wanted.status !== "cooked") {
      await tx.update(plannedMeal).set({ status: wanted.status, snapshot: null, cookedAt: null }).where(eq(plannedMeal.id, meal.id));
    }
    // Whatever it becomes, it first follows the goals and leftovers of today, like a meal that is planned.
    const dishes: MealRow[] = [...sources, { ...meal, status: "planned" }];
    await leaveRemoved(tx, dishes);
    if (wanted.status === "cooked") await markCooked(tx, ctx, [meal.id]);
  });
}
