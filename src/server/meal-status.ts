import { eq } from "drizzle-orm";
import { z } from "zod";
import { plannedMeal } from "@/db/schema/plan";
import { MEAL_STATUSES, type MealStatus } from "@/domain/meal";
import type { Stock } from "@/domain/stock";
import type { MemberCtx } from "./ctx";
import { takeBack } from "./dishes";
import { ConflictError } from "./errors";
import { existing } from "./input";
import { changeList } from "./list-change";
import { giveBack, lockFoodsOf, markCooked } from "./meal-settling";
import { leaveRemoved } from "./meal-shares";
import { deleteLeftovers, lockWithSource } from "./plan";
import type { MealRow } from "./planned-meals";
import { stocksAt } from "./stock";

const statusInput = existing.extend({ status: z.enum(MEAL_STATUSES), removeLeftovers: z.boolean() });

export type Marked = {
  /**
   * The version to send with the next change, or null if the meal is gone. If nothing has changed, it is the one
   * that was sent, as there may be changes that the person has not seen.
   */
  version: number | null;
  /**
   * What this change has done to the stock. Nothing if it is the same as before: a meal that is over counts as eaten
   * anyway, somebody may have counted the food since, and of what was not there, nothing can be taken.
   */
  stock?: "used" | "gaveBack";
};

/**
 * Says that a meal was cooked or skipped, or that it is only planned again. `version` is the one that the
 * person has seen: meanwhile, it can have become another meal, or somebody has said something else about it.
 * The same status twice changes nothing.
 *
 * A leftover that was skipped had given its share back. It only takes place after all if there is still enough
 * of the dish, or else it is a `NotEnoughLeftError`. Of a dish that was not cooked nothing is left, so its
 * leftovers have to go, also those that were marked as eaten: without `removeLeftovers`, skipping it throws a
 * `HasLeftoversError`.
 *
 * A meal of a past day that is planned again counts as cooked as soon as somebody reads the week. Whichever
 * status follows, people who were removed meanwhile are taken out of a meal from today on, and one that was
 * only for them goes. A dish of which something was to be left over stays without them, also a skipped one.
 */
export async function setMealStatus(
  ctx: MemberCtx,
  mealId: string,
  status: MealStatus,
  { version, removeLeftovers }: { version: number; removeLeftovers: boolean },
): Promise<Marked> {
  const wanted = statusInput.parse({ id: mealId, version, status, removeLeftovers });
  return changeList(ctx, async (tx) => {
    const { meal, sources } = await lockWithSource(tx, ctx, wanted.id);
    if (meal.status === wanted.status) return { version: wanted.version };
    if (meal.version !== wanted.version) throw new ConflictError();
    const foods = await lockFoodsOf(tx, ctx, meal.id);
    const now = new Date();
    const before = await stocksAt(tx, ctx, foods, now);
    if (meal.status === "skipped" && meal.sourceMealId) await takeBack(tx, meal, sources.find(({ id }) => id === meal.sourceMealId)!);
    if (wanted.status === "skipped") await deleteLeftovers(tx, meal.id, { isWanted: wanted.removeLeftovers });
    if (meal.status === "cooked") await giveBack(tx, ctx, meal.id);
    // One that is cooked gets that status together with its figures, at the end.
    const next = wanted.status === "cooked" ? "planned" : wanted.status;
    await tx
      .update(plannedMeal)
      .set({ status: next, version: meal.version + 1, snapshot: null, cookedAt: null })
      .where(eq(plannedMeal.id, meal.id));
    // Whatever it becomes, it first follows the goals and leftovers of today, like a meal that is planned.
    const dishes: MealRow[] = [...sources, { ...meal, status: "planned" }];
    await leaveRemoved(tx, dishes, { isCooked: wanted.status !== "planned" });
    if (wanted.status === "cooked") await markCooked(tx, ctx, [meal.id]);
    const [left] = await tx.select({ version: plannedMeal.version }).from(plannedMeal).where(eq(plannedMeal.id, meal.id));
    return { version: left?.version ?? null, stock: difference(before, await stocksAt(tx, ctx, foods, now)) };
  });
}

function difference(before: Map<string, Stock>, after: Map<string, Stock>): Marked["stock"] {
  const added = [...after].map(([id, { grams }]) => grams - before.get(id)!.grams);
  if (added.some((grams) => grams < 0)) return "used";
  return added.some((grams) => grams > 0) ? "gaveBack" : undefined;
}
