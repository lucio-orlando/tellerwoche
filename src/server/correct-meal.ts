import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { todayInZurich } from "@/domain/dates";
import { usedAt } from "@/domain/planned";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { existing } from "./input";
import { type MealInput, mealInput, newMealKey } from "./meal-input";
import { countFrom, giveBack, markCooked, renewFigures } from "./meal-settling";
import { changeMeal, changePlan, deleteMeal, eatersOf, isStoredAs } from "./plan";

/**
 * Changes a meal that may be cooked or skipped already, with the same checks as `saveMeal`. A cooked meal
 * stays cooked, also one that was cooked ahead, unless it moves to a later day: then it is planned again. On a
 * past day every meal counts as cooked afterwards. If only the day or the slot changes, what it used and what
 * everybody got stays. Otherwise both are calculated with the recipe as it is now, and what is left of a dish
 * follows, eaten or not, as it is from the same pot. A meal that is stored already as it was sent is saved.
 */
export async function correctMeal(ctx: MemberCtx, input: MealInput & { id: string; version: number }): Promise<void> {
  const meal = mealInput.parse(input);
  const based = existing.parse(input);
  const change = changePlan(ctx, eatersOf(meal), async (tx, people) => {
    const { id, stored, leftovers, isOnlyMoved } = await changeMeal(tx, ctx, meal, based, { people, evenIfSettled: true });
    const { cookedAt } = stored!;
    // Moved to a later day, it is cooked anew. Otherwise a check since then has already seen that the food was gone.
    const since = meal.date <= stored!.date ? cookedAt : null;
    const isCooked = since !== null || meal.date < todayInZurich();
    if (cookedAt && isCooked && isOnlyMoved) {
      const now = since ?? new Date();
      await countFrom(tx, ctx, id, usedAt(meal, now));
      await tx.update(plannedMeal).set({ cookedAt: now }).where(eq(plannedMeal.id, id));
    } else {
      await giveBack(tx, ctx, id);
      await tx.update(plannedMeal).set({ status: "planned", snapshot: null, cookedAt: null }).where(eq(plannedMeal.id, id));
      if (isCooked) await markCooked(tx, ctx, [id], since ?? new Date());
    }
    if (!isOnlyMoved) await renewFigures(tx, ctx, leftovers.filter(({ status }) => status === "cooked").map((eaten) => eaten.id));
  });
  try {
    await change;
  } catch (error) {
    if (!(error instanceof ConflictError) || !(await isStoredAs(ctx, based.id, meal))) throw error;
  }
}

/**
 * Plans a meal under an ID from the browser. If an answer is lost, nobody knows whether the meal was saved. So
 * the browser sends the same ID with `isAgain`, and then the meal is there once, as it was sent last. Without
 * `isAgain` it is a try that arrives after the one that followed it, and changes nothing. Of a meal that was
 * deleted nothing is left, so then it is planned again.
 */
export async function saveNewMeal(ctx: MemberCtx, input: MealInput, key: { newId: string; isAgain: boolean }): Promise<void> {
  const meal = mealInput.parse(input);
  const { newId, isAgain } = newMealKey.parse(key);
  const plan = () =>
    changePlan(ctx, eatersOf(meal), (tx, people) => changeMeal(tx, ctx, meal, {}, { people, evenIfSettled: false, newId }));
  const find = async () => {
    const [found] = await db
      .select({ householdId: plannedMeal.householdId, type: plannedMeal.type })
      .from(plannedMeal)
      .where(eq(plannedMeal.id, newId));
    return found;
  };
  let there = await find();
  if (!there) {
    try {
      await plan();
      return;
    } catch (error) {
      // The other try can have come first after all. A leftover of it then takes what this one wants.
      there = await find();
      if (!there) throw error;
    }
  }
  if (there.householdId !== ctx.householdId) throw new NotFoundError();
  if (!isAgain) throw new ConflictError();
  if ((there.type === "leftover") === (meal.type === "leftover")) return correctMeal(ctx, { ...meal, id: newId, version: 1 });
  // A leftover cannot become anything else, and nothing else a leftover.
  await deleteMeal(ctx, newId, { version: 1, withLeftovers: false });
  await plan();
}
